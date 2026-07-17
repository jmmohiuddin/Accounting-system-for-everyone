import { accountRepository } from '../../repositories/account-repository/account.repository.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import { moneyAccountRepository } from '../../repositories/money-account-repository/money-account.repository.js';
import type { MoneyAccountRepository } from '../../repositories/money-account-repository/types.js';
import { journalPostingService } from '../journal-posting/journal-posting.service.js';
import type { JournalEntryWithLines, JournalPostingService } from '../journal-posting/types.js';
import { equityEngine } from '../equity-engine/equity-engine.service.js';
import type { EquityEngine } from '../equity-engine/types.js';
import { resolveAccountByCode } from '../shared/resolve-account-by-code.js';
import { resolveMoneyLocation } from '../shared/resolve-money-location.js';
import {
  InvestCapitalSchema,
  RecordAssetConversionSchema,
  RecordClientPaymentSchema,
  RecordExpenseSchema,
  RecordIncomeSchema,
  RecordSubscriptionPaymentSchema,
  RecordTransferSchema,
  RecordVendorPaymentSchema,
  ReturnCapitalSchema,
  WithdrawProfitSchema,
  type InvestCapitalInput,
  type RecordAssetConversionInput,
  type RecordClientPaymentInput,
  type RecordExpenseInput,
  type RecordIncomeInput,
  type RecordSubscriptionPaymentInput,
  type RecordTransferInput,
  type RecordVendorPaymentInput,
  type ReturnCapitalInput,
  type WithdrawProfitInput,
} from './schemas.js';
import type { TransactionEngine } from './types.js';

/**
 * Converts every founder-facing action into accounting entries (Architecture
 * §2.3, §28 UX-03). No module may bypass this — every feature that produces
 * accounting entries goes through Transaction Engine.
 *
 * Transaction Engine itself never touches a 31xx/32xx equity account
 * directly — the three founder-equity actions (investCapital, returnCapital,
 * withdrawProfit) delegate to Equity Engine, which is the Development
 * Specification's sole code path allowed to do that. Everything else posts
 * directly through Journal Posting Service.
 */
export class TransactionEngineImpl implements TransactionEngine {
  constructor(
    private readonly accounts: AccountRepository = accountRepository,
    private readonly moneyAccounts: MoneyAccountRepository = moneyAccountRepository,
    private readonly journalPosting: JournalPostingService = journalPostingService,
    private readonly equity: EquityEngine = equityEngine,
  ) {}

  async recordExpense(input: RecordExpenseInput): Promise<JournalEntryWithLines> {
    const parsed = RecordExpenseSchema.parse(input);
    const { moneyAccount, moneyGLAccount } = await resolveMoneyLocation(
      this.moneyAccounts,
      this.accounts,
      parsed.moneyAccountId,
    );
    const expenseAccount = await resolveAccountByCode(
      this.accounts,
      parsed.categoryAccountCode,
      'EXPENSE',
    );

    // EX-09: subject to the Two-Check Rule like every other outflow — an
    // expense that the money location can't cover is rejected by Trigger 3,
    // not silently allowed. (An unpaid bill / Vendor Due is a Phase 2
    // feature; Phase 1A only has the immediate-cash-payment shape.)
    return this.journalPosting.post({
      entryType: 'EXPENSE',
      entryDate: parsed.entryDate,
      createdByFounderId: parsed.createdByFounderId,
      reason: parsed.description,
      lines: [
        { accountId: expenseAccount.id, debit: parsed.amount },
        { accountId: moneyGLAccount.id, credit: parsed.amount, moneyAccountId: moneyAccount.id },
      ],
    });
  }

  async recordIncome(input: RecordIncomeInput): Promise<JournalEntryWithLines> {
    const parsed = RecordIncomeSchema.parse(input);
    const { moneyAccount, moneyGLAccount } = await resolveMoneyLocation(
      this.moneyAccounts,
      this.accounts,
      parsed.moneyAccountId,
    );
    const revenueAccount = await resolveAccountByCode(
      this.accounts,
      parsed.revenueAccountCode,
      'REVENUE',
    );

    return this.journalPosting.post({
      entryType: 'REVENUE',
      entryDate: parsed.entryDate,
      createdByFounderId: parsed.createdByFounderId,
      reason: parsed.description,
      lines: [
        { accountId: moneyGLAccount.id, debit: parsed.amount, moneyAccountId: moneyAccount.id },
        { accountId: revenueAccount.id, credit: parsed.amount },
      ],
    });
  }

  async recordTransfer(input: RecordTransferInput): Promise<JournalEntryWithLines> {
    const parsed = RecordTransferSchema.parse(input);
    const [from, to] = await Promise.all([
      resolveMoneyLocation(this.moneyAccounts, this.accounts, parsed.fromMoneyAccountId),
      resolveMoneyLocation(this.moneyAccounts, this.accounts, parsed.toMoneyAccountId),
    ]);

    // Example E: an internal transfer never touches equity — Trigger 2
    // enforces this at the database level regardless of what's posted here.
    return this.journalPosting.post({
      entryType: 'TRANSFER',
      entryDate: parsed.entryDate,
      createdByFounderId: parsed.createdByFounderId,
      lines: [
        {
          accountId: to.moneyGLAccount.id,
          debit: parsed.amount,
          moneyAccountId: to.moneyAccount.id,
        },
        {
          accountId: from.moneyGLAccount.id,
          credit: parsed.amount,
          moneyAccountId: from.moneyAccount.id,
        },
      ],
    });
  }

  async recordAssetConversion(input: RecordAssetConversionInput): Promise<JournalEntryWithLines> {
    const parsed = RecordAssetConversionSchema.parse(input);
    const { moneyAccount, moneyGLAccount } = await resolveMoneyLocation(
      this.moneyAccounts,
      this.accounts,
      parsed.moneyAccountId,
    );
    const fixedAssetsAccount = await this.accounts.getByCodeOrThrow('1500');

    // Example F: converting cash into a non-cash asset never touches
    // equity or company net worth — an asset purchase, not an expense.
    // No Asset Register row is created here (Architecture §13 is Phase 2);
    // this posts only the ledger-level fact.
    return this.journalPosting.post({
      entryType: 'ASSET_CONVERSION',
      entryDate: parsed.entryDate,
      createdByFounderId: parsed.createdByFounderId,
      reason: parsed.description,
      lines: [
        { accountId: fixedAssetsAccount.id, debit: parsed.amount },
        { accountId: moneyGLAccount.id, credit: parsed.amount, moneyAccountId: moneyAccount.id },
      ],
    });
  }

  async investCapital(input: InvestCapitalInput): Promise<JournalEntryWithLines> {
    const parsed = InvestCapitalSchema.parse(input);
    return this.equity.contributeCapital(parsed);
  }

  async returnCapital(input: ReturnCapitalInput): Promise<JournalEntryWithLines> {
    const parsed = ReturnCapitalSchema.parse(input);
    return this.equity.returnCapital(parsed);
  }

  async withdrawProfit(input: WithdrawProfitInput): Promise<JournalEntryWithLines> {
    const parsed = WithdrawProfitSchema.parse(input);
    return this.equity.withdrawProfit(parsed);
  }

  // ── Business Layer wrappers (two-layer module architecture, DECISIONS.md)
  // ── — each delegates entirely to an existing Accounting Layer method
  // ── above. Zero duplicated posting logic: if recordExpense or
  // ── recordIncome ever changes, these three change with it automatically,
  // ── by construction, not by remembering to keep two copies in sync.

  async recordSubscriptionPayment(
    input: RecordSubscriptionPaymentInput,
  ): Promise<JournalEntryWithLines> {
    const parsed = RecordSubscriptionPaymentSchema.parse(input);
    return this.recordExpense({
      categoryAccountCode: parsed.categoryAccountCode,
      amount: parsed.amount,
      moneyAccountId: parsed.moneyAccountId,
      createdByFounderId: parsed.createdByFounderId,
      entryDate: parsed.entryDate,
      description: `Subscription: ${parsed.subscriptionName}`,
    });
  }

  async recordVendorPayment(input: RecordVendorPaymentInput): Promise<JournalEntryWithLines> {
    const parsed = RecordVendorPaymentSchema.parse(input);
    return this.recordExpense({
      categoryAccountCode: parsed.categoryAccountCode,
      amount: parsed.amount,
      moneyAccountId: parsed.moneyAccountId,
      createdByFounderId: parsed.createdByFounderId,
      entryDate: parsed.entryDate,
      description: `Vendor payment: ${parsed.vendorName}`,
    });
  }

  async recordClientPayment(input: RecordClientPaymentInput): Promise<JournalEntryWithLines> {
    const parsed = RecordClientPaymentSchema.parse(input);
    return this.recordIncome({
      revenueAccountCode: parsed.revenueAccountCode,
      amount: parsed.amount,
      moneyAccountId: parsed.moneyAccountId,
      createdByFounderId: parsed.createdByFounderId,
      entryDate: parsed.entryDate,
      description: `Client payment: ${parsed.clientName}`,
    });
  }
}

export const transactionEngine = new TransactionEngineImpl();
