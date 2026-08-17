import { Prisma, type Account, type MoneyDeposit } from '@prisma/client';
import { generateId } from '../../lib/id.js';
import { NotFoundError, ValidationError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { accountRepository } from '../../repositories/account-repository/account.repository.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import { moneyAccountRepository } from '../../repositories/money-account-repository/money-account.repository.js';
import type { MoneyAccountRepository } from '../../repositories/money-account-repository/types.js';
import { moneyDepositRepository } from '../../repositories/money-deposit-repository/money-deposit.repository.js';
import type { MoneyDepositRepository } from '../../repositories/money-deposit-repository/types.js';
import { moneyDepositUnitOfWork } from '../../repositories/money-deposit-unit-of-work/money-deposit-unit-of-work.js';
import type { MoneyDepositUnitOfWork } from '../../repositories/money-deposit-unit-of-work/types.js';
import {
  journalPostingService,
  rethrowKnownOrMapDatabaseError,
} from '../journal-posting/journal-posting.service.js';
import type { JournalPostingService } from '../journal-posting/types.js';
import { accountResolver } from '../account-resolver/account-resolver.service.js';
import type { AccountResolver } from '../account-resolver/types.js';
import { resolveMoneyLocation } from '../shared/resolve-money-location.js';
import type {
  CreateMoneyDepositInput,
  MoneyDepositListFilter,
  MoneyDepositService,
} from './types.js';

export class MoneyDepositServiceImpl implements MoneyDepositService {
  constructor(
    private readonly moneyDeposits: MoneyDepositRepository = moneyDepositRepository,
    private readonly accounts: AccountRepository = accountRepository,
    private readonly resolver: AccountResolver = accountResolver,
    private readonly moneyAccounts: MoneyAccountRepository = moneyAccountRepository,
    private readonly journalPosting: JournalPostingService = journalPostingService,
    private readonly moneyDepositUow: MoneyDepositUnitOfWork = moneyDepositUnitOfWork,
    private readonly events: EventPublisher = eventBus,
  ) {}

  async createMoneyDeposit(input: CreateMoneyDepositInput): Promise<MoneyDeposit> {
    const amount = new Prisma.Decimal(input.amount);
    if (!amount.greaterThan(0)) {
      throw new ValidationError('A Money Deposit amount must be greater than zero');
    }
    if (
      (input.reason === 'OWNER_CAPITAL' || input.reason === 'FOUNDER_LOAN') &&
      !input.relatedFounderId
    ) {
      throw new ValidationError(
        `A Money Deposit with reason ${input.reason} needs to say which founder`,
      );
    }

    const { moneyAccount, moneyGLAccount } = await resolveMoneyLocation(
      this.moneyAccounts,
      this.resolver,
      input.moneyAccountId,
    );
    const { entryType, creditAccount, creditLineFounderId } = await this.resolvePosting(input);
    const date = input.date ?? new Date();

    let postedReferenceNumber = '';
    let moneyDeposit: MoneyDeposit;
    try {
      moneyDeposit = await this.moneyDepositUow.runSerializable(async (ctx) => {
        const entry = await this.journalPosting.postWithinTransaction(ctx, {
          entryType,
          entryDate: date,
          createdByFounderId: input.createdByFounderId,
          reason: input.note || `Money added: ${input.reason}`,
          lines: [
            { accountId: moneyGLAccount.id, debit: amount, moneyAccountId: moneyAccount.id },
            {
              accountId: creditAccount.id,
              credit: amount,
              // Null for the three business-wide reasons; set only where the
              // credited account belongs to an owner. See `resolvePosting`.
              ...(creditLineFounderId ? { founderId: creditLineFounderId } : {}),
            },
          ],
        });
        postedReferenceNumber = entry.referenceNumber;

        return ctx.moneyDepositRepository.create({
          id: generateId(),
          date,
          amount,
          moneyAccountId: moneyAccount.id,
          reason: input.reason,
          relatedFounderId: input.relatedFounderId,
          note: input.note,
          journalEntryId: entry.id,
          createdByFounderId: input.createdByFounderId,
        });
      });
    } catch (error) {
      // Same reasoning as OfficeExpenseService — a Two-Check Rule (BR-19)
      // rejection must surface as 422, not a generic 500.
      throw rethrowKnownOrMapDatabaseError(error);
    }

    this.publishCreated(moneyDeposit, postedReferenceNumber, entryType);
    return moneyDeposit;
  }

  /** The one piece of "accounting knowledge" this whole feature exists to
   * hide from the founder — see schema.prisma's MoneyDeposit comment for
   * the full reasoning behind each mapping.
   *
   * Each reason that doesn't name a founder maps to a fixed GL account the
   * founder never picks; each is asked for by its semantic role, so the
   * mapping survives a business renaming or renumbering its chart (R-11,
   * TR-COA-01). OWNER_CAPITAL is the odd one out — it's per-founder, so it
   * still resolves through the founder's own CAPITAL equity account. */
  private async resolvePosting(input: CreateMoneyDepositInput): Promise<{
    entryType: 'CAPITAL_CONTRIBUTION' | 'REVENUE' | 'FOUNDER_LOAN';
    creditAccount: Account;
    /**
     * The owner the credited account belongs to, or null where it belongs to
     * the business. Returned so the caller can TAG THE LINE with it.
     *
     * This is not decoration. An owner-scoped account (`accounts.founderId`
     * set) reached by a line that names no owner is money the trial balance
     * counts and every owner-scoped read leaves out — so the books balance
     * while that owner's capital is quietly understated. OWNER_CAPITAL
     * credited exactly such an account and tagged nothing, which is the bug
     * `owner-attribution-consistent` exists to catch.
     *
     * The three business-wide reasons return null deliberately: tagging a
     * revenue or payable line with an owner would make an account-scoped
     * read and an owner-scoped read of the same posting disagree, which is
     * the same defect facing the other way.
     */
    creditLineFounderId: string | null;
  }> {
    switch (input.reason) {
      case 'OWNER_CAPITAL': {
        const founderId = input.relatedFounderId as string;
        const creditAccount = await this.accounts.getFirstByFounderAndSubtypeOrThrow(
          founderId,
          'CAPITAL',
        );
        return {
          entryType: 'CAPITAL_CONTRIBUTION',
          creditAccount,
          creditLineFounderId: founderId,
        };
      }
      case 'CLIENT_PAYMENT': {
        const creditAccount = await this.resolver.resolve('SALES_REVENUE');
        return { entryType: 'REVENUE', creditAccount, creditLineFounderId: null };
      }
      case 'OTHER_INCOME': {
        const creditAccount = await this.resolver.resolve('OTHER_INCOME');
        return { entryType: 'REVENUE', creditAccount, creditLineFounderId: null };
      }
      case 'FOUNDER_LOAN': {
        // The founder LENT this money; it is a liability of the business,
        // not a movement in their equity. `relatedFounderId` records who
        // lent it on the deposit row — the LINE stays untagged, because
        // 2500 Loans from Founders belongs to the business.
        const creditAccount = await this.resolver.resolve('NOTES_PAYABLE');
        return { entryType: 'FOUNDER_LOAN', creditAccount, creditLineFounderId: null };
      }
    }
  }

  async listMoneyDeposits(filter: MoneyDepositListFilter = {}): Promise<MoneyDeposit[]> {
    return this.moneyDeposits.findMany(filter);
  }

  async getMoneyDeposit(id: string): Promise<MoneyDeposit> {
    const moneyDeposit = await this.moneyDeposits.findById(id);
    if (!moneyDeposit) {
      throw new NotFoundError(`Money Deposit ${id} does not exist`);
    }
    return moneyDeposit;
  }

  async archiveMoneyDeposit(id: string): Promise<void> {
    const existing = await this.moneyDeposits.findById(id);
    if (!existing) {
      throw new NotFoundError(`Money Deposit ${id} does not exist`);
    }
    await this.moneyDeposits.archive(id);
  }

  /** Best-effort, post-commit only — same reasoning as every other
   * publisher in this codebase. */
  private publishCreated(
    moneyDeposit: MoneyDeposit,
    referenceNumber: string,
    entryType: 'CAPITAL_CONTRIBUTION' | 'REVENUE' | 'FOUNDER_LOAN',
  ): void {
    try {
      this.events.publish(
        createEvent('journal.posted', {
          entryId: moneyDeposit.journalEntryId,
          referenceNumber,
          entryType,
          createdByFounderId: moneyDeposit.createdByFounderId,
        }),
      );
      this.events.publish(
        createEvent('moneyDeposit.created', {
          moneyDepositId: moneyDeposit.id,
          journalEntryId: moneyDeposit.journalEntryId,
          amount: moneyDeposit.amount.toFixed(2),
          createdByFounderId: moneyDeposit.createdByFounderId,
        }),
      );
    } catch {
      // Deliberately swallowed — same reasoning as every other post-commit
      // publisher in this codebase.
    }
  }
}

export const moneyDepositService = new MoneyDepositServiceImpl();
