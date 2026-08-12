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
import { resolveMoneyLocation } from '../shared/resolve-money-location.js';
import type {
  CreateMoneyDepositInput,
  MoneyDepositListFilter,
  MoneyDepositService,
} from './types.js';

/** Fixed GL accounts for the reasons that don't name a founder — a
 * founder never picks an account directly (schema.prisma's MoneyDeposit
 * comment has the full mapping/reasoning). */
const CLIENT_PAYMENT_ACCOUNT_CODE = '4100'; // Project Revenue
const OTHER_INCOME_ACCOUNT_CODE = '7200'; // Other Income
const FOUNDER_LOAN_ACCOUNT_CODE = '2500'; // Loans from Founders

export class MoneyDepositServiceImpl implements MoneyDepositService {
  constructor(
    private readonly moneyDeposits: MoneyDepositRepository = moneyDepositRepository,
    private readonly accounts: AccountRepository = accountRepository,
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
      this.accounts,
      input.moneyAccountId,
    );
    const { entryType, creditAccount } = await this.resolvePosting(input);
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
            { accountId: creditAccount.id, credit: amount },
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
   * the full reasoning behind each mapping. */
  private async resolvePosting(
    input: CreateMoneyDepositInput,
  ): Promise<{
    entryType: 'CAPITAL_CONTRIBUTION' | 'REVENUE' | 'FOUNDER_LOAN';
    creditAccount: Account;
  }> {
    switch (input.reason) {
      case 'OWNER_CAPITAL': {
        const creditAccount = await this.accounts.getFirstByFounderAndSubtypeOrThrow(
          input.relatedFounderId as string,
          'CAPITAL',
        );
        return { entryType: 'CAPITAL_CONTRIBUTION', creditAccount };
      }
      case 'CLIENT_PAYMENT': {
        const creditAccount = await this.accounts.getByCodeOrThrow(CLIENT_PAYMENT_ACCOUNT_CODE);
        return { entryType: 'REVENUE', creditAccount };
      }
      case 'OTHER_INCOME': {
        const creditAccount = await this.accounts.getByCodeOrThrow(OTHER_INCOME_ACCOUNT_CODE);
        return { entryType: 'REVENUE', creditAccount };
      }
      case 'FOUNDER_LOAN': {
        const creditAccount = await this.accounts.getByCodeOrThrow(FOUNDER_LOAN_ACCOUNT_CODE);
        return { entryType: 'FOUNDER_LOAN', creditAccount };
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
