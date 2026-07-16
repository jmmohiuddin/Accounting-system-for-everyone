import type { PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { ValidationError } from '../../errors/AppError.js';
import { journalPostingService } from '../journal-posting/journal-posting.service.js';
import type { JournalEntryWithLines, JournalPostingService } from '../journal-posting/types.js';
import { equityEngine } from '../equity-engine/equity-engine.service.js';
import type { EquityEngine } from '../equity-engine/types.js';
import { glCodeForMoneyAccountType } from '../shared/money-location-gl.js';
import {
  InvestCapitalSchema,
  RecordAssetConversionSchema,
  RecordExpenseSchema,
  RecordIncomeSchema,
  RecordTransferSchema,
  ReturnCapitalSchema,
  WithdrawProfitSchema,
  type InvestCapitalInput,
  type RecordAssetConversionInput,
  type RecordExpenseInput,
  type RecordIncomeInput,
  type RecordTransferInput,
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
    private readonly db: PrismaClient = defaultPrisma,
    private readonly journalPosting: JournalPostingService = journalPostingService,
    private readonly equity: EquityEngine = equityEngine,
  ) {}

  async recordExpense(input: RecordExpenseInput): Promise<JournalEntryWithLines> {
    const parsed = RecordExpenseSchema.parse(input);

    const moneyAccount = await this.db.moneyAccount.findUniqueOrThrow({
      where: { id: parsed.moneyAccountId },
    });
    const moneyGLAccount = await this.db.account.findUniqueOrThrow({
      where: { code: glCodeForMoneyAccountType(moneyAccount.type) },
    });
    const expenseAccount = await this.db.account.findUniqueOrThrow({
      where: { code: parsed.categoryAccountCode },
    });
    if (expenseAccount.type !== 'EXPENSE') {
      throw new ValidationError(
        `Account ${parsed.categoryAccountCode} (${expenseAccount.name}) is not an EXPENSE account`,
      );
    }

    // EX-09: subject to the Two-Check Rule like every other outflow — an
    // expense that the money location can't cover is rejected by Trigger 3,
    // not silently allowed. (An unpaid bill / Vendor Due is a Phase 2
    // feature; Phase 1A only has the immediate-cash-payment shape.)
    return this.journalPosting.post({
      entryType: 'EXPENSE',
      entryDate: parsed.entryDate,
      createdByFounderId: parsed.createdByFounderId,
      lines: [
        { accountId: expenseAccount.id, debit: parsed.amount },
        { accountId: moneyGLAccount.id, credit: parsed.amount, moneyAccountId: moneyAccount.id },
      ],
    });
  }

  async recordIncome(input: RecordIncomeInput): Promise<JournalEntryWithLines> {
    const parsed = RecordIncomeSchema.parse(input);

    const moneyAccount = await this.db.moneyAccount.findUniqueOrThrow({
      where: { id: parsed.moneyAccountId },
    });
    const moneyGLAccount = await this.db.account.findUniqueOrThrow({
      where: { code: glCodeForMoneyAccountType(moneyAccount.type) },
    });
    const revenueAccount = await this.db.account.findUniqueOrThrow({
      where: { code: parsed.revenueAccountCode },
    });
    if (revenueAccount.type !== 'REVENUE') {
      throw new ValidationError(
        `Account ${parsed.revenueAccountCode} (${revenueAccount.name}) is not a REVENUE account`,
      );
    }

    return this.journalPosting.post({
      entryType: 'REVENUE',
      entryDate: parsed.entryDate,
      createdByFounderId: parsed.createdByFounderId,
      lines: [
        { accountId: moneyGLAccount.id, debit: parsed.amount, moneyAccountId: moneyAccount.id },
        { accountId: revenueAccount.id, credit: parsed.amount },
      ],
    });
  }

  async recordTransfer(input: RecordTransferInput): Promise<JournalEntryWithLines> {
    const parsed = RecordTransferSchema.parse(input);

    const [fromAccount, toAccount] = await Promise.all([
      this.db.moneyAccount.findUniqueOrThrow({ where: { id: parsed.fromMoneyAccountId } }),
      this.db.moneyAccount.findUniqueOrThrow({ where: { id: parsed.toMoneyAccountId } }),
    ]);
    const [fromGLAccount, toGLAccount] = await Promise.all([
      this.db.account.findUniqueOrThrow({
        where: { code: glCodeForMoneyAccountType(fromAccount.type) },
      }),
      this.db.account.findUniqueOrThrow({
        where: { code: glCodeForMoneyAccountType(toAccount.type) },
      }),
    ]);

    // Example E: an internal transfer never touches equity — Trigger 2
    // enforces this at the database level regardless of what's posted here.
    return this.journalPosting.post({
      entryType: 'TRANSFER',
      entryDate: parsed.entryDate,
      createdByFounderId: parsed.createdByFounderId,
      lines: [
        { accountId: toGLAccount.id, debit: parsed.amount, moneyAccountId: toAccount.id },
        { accountId: fromGLAccount.id, credit: parsed.amount, moneyAccountId: fromAccount.id },
      ],
    });
  }

  async recordAssetConversion(input: RecordAssetConversionInput): Promise<JournalEntryWithLines> {
    const parsed = RecordAssetConversionSchema.parse(input);

    const moneyAccount = await this.db.moneyAccount.findUniqueOrThrow({
      where: { id: parsed.moneyAccountId },
    });
    const moneyGLAccount = await this.db.account.findUniqueOrThrow({
      where: { code: glCodeForMoneyAccountType(moneyAccount.type) },
    });
    const fixedAssetsAccount = await this.db.account.findUniqueOrThrow({ where: { code: '1500' } });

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
}

export const transactionEngine = new TransactionEngineImpl();
