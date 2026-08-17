import { NotFoundError } from '../../errors/AppError.js';
import { accountRepository } from '../../repositories/account-repository/account.repository.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import { moneyAccountRepository } from '../../repositories/money-account-repository/money-account.repository.js';
import type { MoneyAccountRepository } from '../../repositories/money-account-repository/types.js';
import { journalPostingService } from '../journal-posting/journal-posting.service.js';
import type { JournalEntryWithLines } from '../journal-posting/types.js';
import type { JournalPostingService } from '../journal-posting/types.js';
import { accountResolver } from '../account-resolver/account-resolver.service.js';
import type { AccountResolver } from '../account-resolver/types.js';
import { resolveMoneyLocation } from '../shared/resolve-money-location.js';
import type {
  ContributeCapitalInput,
  EquityEngine,
  ReturnCapitalInput,
  WithdrawProfitInput,
} from './types.js';

/**
 * The three owner-initiated movements of money into and out of equity —
 * Capital Contribution, Capital Return, Profit Withdrawal (Architecture §6).
 * The only code path allowed to construct journal lines touching 31xx/32xx
 * founder-equity accounts (Development Specification §2.1). Never writes to
 * journal_entries/journal_lines directly — always posts through Journal
 * Posting Service.
 *
 * ── Profit does NOT reach equity through this service ───────────────────
 *
 * It used to. `allocateProfitOrLoss` swept Income Summary into the two
 * founders' Profit Share accounts 50/50 (old SEC-01), and hard-failed
 * unless the business had exactly two owners. PRD §11.6 supersedes that
 * governance rule, and Close Service's four-step close (FR-142,
 * close-service/closing-entries.ts) drains the SAME Income Summary into
 * Retained Earnings. Two drains on one account is a double-allocation trap
 * the moment both are reachable, so the 50/50 sweep is retired and the
 * close is the single path by which a period's profit reaches equity.
 *
 * What this service still does is orthogonal to that: it moves money
 * between a Money Location and a named owner's equity, at the owner's
 * request, on a date they choose. Nothing here computes anyone's share of
 * anything — which is exactly why per-owner ownership percentages (PRD
 * §11.4) can be added later without unpicking any of it.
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
    private readonly resolver: AccountResolver = accountResolver,
    private readonly moneyAccounts: MoneyAccountRepository = moneyAccountRepository,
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

  private async resolveMoneyAndEquity(
    moneyAccountId: string,
    founderId: string,
    equitySubtype: 'CAPITAL' | 'PROFIT_SHARE',
  ) {
    const { moneyAccount, moneyGLAccount } = await resolveMoneyLocation(
      this.moneyAccounts,
      this.resolver,
      moneyAccountId,
    );
    // founderId is caller-supplied (the API's request body) — an unknown one
    // is an ordinary failure mode, not a broken-seed situation. Found during
    // the same hardening pass as resolveMoneyLocation's identical fix.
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
