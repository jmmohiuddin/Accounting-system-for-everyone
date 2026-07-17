import { Prisma } from '@prisma/client';
import { NotFoundError, ValidationError } from '../../errors/AppError.js';
import { accountRepository } from '../../repositories/account-repository/account.repository.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import { founderRepository } from '../../repositories/founder-repository/founder.repository.js';
import type { FounderRepository } from '../../repositories/founder-repository/types.js';
import { moneyAccountRepository } from '../../repositories/money-account-repository/money-account.repository.js';
import type { MoneyAccountRepository } from '../../repositories/money-account-repository/types.js';
import { journalPostingService } from '../journal-posting/journal-posting.service.js';
import type { JournalEntryWithLines, JournalLineInput } from '../journal-posting/types.js';
import type { JournalPostingService } from '../journal-posting/types.js';
import { resolveMoneyLocation } from '../shared/resolve-money-location.js';
import { creditNormalLine, debitNormalLine } from '../shared/signed-amount-line.js';
import { splitProfitOrLoss50_50 } from './rounding.js';
import type {
  AllocateProfitOrLossInput,
  ContributeCapitalInput,
  EquityEngine,
  ReturnCapitalInput,
  WithdrawProfitInput,
} from './types.js';

/**
 * Capital, Profit Share, and the 50/50 Profit/Loss Allocation sweep
 * (Architecture §6, §7). The only code path allowed to construct journal
 * lines touching 31xx/32xx founder-equity accounts (Development
 * Specification §2.1). Never writes to journal_entries/journal_lines
 * directly — always posts through Journal Posting Service.
 *
 * Deliberately does NOT duplicate any DB-trigger-enforced rule in
 * application code:
 *   - BR-25's Capital Return cap formula lives ONLY in Trigger 3
 *     (triggers.sql) — returnCapital() below does not pre-check it. A
 *     rejected return surfaces as CapitalReturnCapExceededError.
 *   - WD-02's Profit Share floor lives ONLY in Trigger 3 — withdrawProfit()
 *     does not pre-check it. A rejected withdrawal surfaces as
 *     InsufficientProfitShareError.
 * Reimplementing either formula here would create exactly the
 * "financial logic exists in two places that can drift apart" risk the
 * Development Specification's engineering rules exist to prevent.
 */
export class EquityEngineImpl implements EquityEngine {
  constructor(
    private readonly accounts: AccountRepository = accountRepository,
    private readonly moneyAccounts: MoneyAccountRepository = moneyAccountRepository,
    private readonly founders: FounderRepository = founderRepository,
    private readonly journalPosting: JournalPostingService = journalPostingService,
  ) {}

  async contributeCapital(input: ContributeCapitalInput): Promise<JournalEntryWithLines> {
    const { moneyGLAccount, moneyAccount, equityAccount } = await this.resolveMoneyAndEquity(
      input.moneyAccountId,
      input.founderId,
      'CAPITAL',
    );

    return this.journalPosting.post({
      entryType: 'CAPITAL_CONTRIBUTION',
      entryDate: input.entryDate,
      createdByFounderId: input.createdByFounderId,
      lines: [
        { accountId: moneyGLAccount.id, debit: input.amount, moneyAccountId: moneyAccount.id },
        { accountId: equityAccount.id, credit: input.amount, founderId: input.founderId },
      ],
    });
  }

  async returnCapital(input: ReturnCapitalInput): Promise<JournalEntryWithLines> {
    const { moneyGLAccount, moneyAccount, equityAccount } = await this.resolveMoneyAndEquity(
      input.moneyAccountId,
      input.founderId,
      'CAPITAL',
    );

    // No app-level BR-25 cap check — see class doc.
    return this.journalPosting.post({
      entryType: 'CAPITAL_RETURN',
      entryDate: input.entryDate,
      createdByFounderId: input.createdByFounderId,
      lines: [
        { accountId: equityAccount.id, debit: input.amount, founderId: input.founderId },
        { accountId: moneyGLAccount.id, credit: input.amount, moneyAccountId: moneyAccount.id },
      ],
    });
  }

  async withdrawProfit(input: WithdrawProfitInput): Promise<JournalEntryWithLines> {
    const { moneyGLAccount, moneyAccount, equityAccount } = await this.resolveMoneyAndEquity(
      input.moneyAccountId,
      input.founderId,
      'PROFIT_SHARE',
    );

    // No app-level WD-02 floor check — see class doc.
    return this.journalPosting.post({
      entryType: 'PROFIT_WITHDRAWAL',
      entryDate: input.entryDate,
      createdByFounderId: input.createdByFounderId,
      lines: [
        { accountId: equityAccount.id, debit: input.amount, founderId: input.founderId },
        { accountId: moneyGLAccount.id, credit: input.amount, moneyAccountId: moneyAccount.id },
      ],
    });
  }

  async allocateProfitOrLoss(input: AllocateProfitOrLossInput): Promise<JournalEntryWithLines> {
    const net = new Prisma.Decimal(input.netAmount);
    if (net.equals(0)) {
      throw new ValidationError('Nothing to allocate — net amount is zero');
    }

    const { eachFounderShare, retainedEarningsResidual } = splitProfitOrLoss50_50(net);

    const founders = await this.founders.findAll();
    if (founders.length !== 2) {
      throw new ValidationError(
        `Expected exactly 2 founders (Architecture SEC-01); found ${founders.length}`,
      );
    }

    const plSummaryAccount = await this.accounts.getByCodeOrThrow('3900');
    const retainedEarningsAccount = await this.accounts.getByCodeOrThrow('3300');

    const lines: JournalLineInput[] = [debitNormalLine(plSummaryAccount.id, net)];

    for (const founder of founders) {
      const profitShareAccount = await this.accounts.getFirstByFounderAndSubtypeOrThrow(
        founder.id,
        'PROFIT_SHARE',
      );
      lines.push(
        creditNormalLine(profitShareAccount.id, eachFounderShare, { founderId: founder.id }),
      );
    }

    if (!retainedEarningsResidual.equals(0)) {
      lines.push(creditNormalLine(retainedEarningsAccount.id, retainedEarningsResidual));
    }

    return this.journalPosting.post({
      // AR-09 / §7.1: PROFIT_ALLOCATION and LOSS_ALLOCATION are structurally
      // symmetric here, but the entry type matters to Trigger 3 — only
      // LOSS_ALLOCATION is exempt from the Profit Share floor, since a loss
      // must be able to take Profit Share negative.
      entryType: net.isPositive() ? 'PROFIT_ALLOCATION' : 'LOSS_ALLOCATION',
      entryDate: input.entryDate,
      createdByFounderId: input.createdByFounderId,
      sourceEntryId: input.sourceEntryId,
      lines,
    });
  }

  private async resolveMoneyAndEquity(
    moneyAccountId: string,
    founderId: string,
    equitySubtype: 'CAPITAL' | 'PROFIT_SHARE',
  ) {
    const { moneyAccount, moneyGLAccount } = await resolveMoneyLocation(
      this.moneyAccounts,
      this.accounts,
      moneyAccountId,
    );
    // founderId is caller-supplied (the API's request body, eventually) —
    // an unknown one is an ordinary failure mode, not a broken-seed
    // situation (unlike allocateProfitOrLoss's per-founder lookup above,
    // which only ever iterates seeded founders). Found during the same
    // hardening pass as resolveMoneyLocation's identical fix.
    const equityAccount = await this.accounts.findFirstByFounderAndSubtype(
      founderId,
      equitySubtype,
    );
    if (!equityAccount) {
      throw new NotFoundError(
        `Founder ${founderId} does not exist or is missing a ${equitySubtype} account`,
      );
    }
    return { moneyAccount, moneyGLAccount, equityAccount };
  }
}

export const equityEngine = new EquityEngineImpl();
