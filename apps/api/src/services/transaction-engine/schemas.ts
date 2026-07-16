import { z } from 'zod';

/**
 * Validation schemas for every founder-facing action Transaction Engine
 * accepts (Architecture §28 UX-03's action list, scoped to what Phase 1A's
 * core-ledger-only schema can post: Record Income, Record Expense, Move
 * Money, Buy/Record Asset, Invest Capital, Withdraw Profit, Return
 * Capital). Pure, DB-independent — see schemas.test.ts.
 */

const decimalAmount = z
  .string()
  .regex(/^\d+(\.\d{1,2})?$/, 'Amount must be a decimal string with at most 2 decimal places')
  .refine((v) => Number(v) > 0, 'Amount must be greater than zero');

const uuid = z.string().uuid();

export const RecordExpenseSchema = z.object({
  categoryAccountCode: z.string().min(1),
  amount: decimalAmount,
  moneyAccountId: uuid,
  createdByFounderId: uuid,
  entryDate: z.coerce.date().optional(),
  description: z.string().optional(),
});
export type RecordExpenseInput = z.infer<typeof RecordExpenseSchema>;

export const RecordIncomeSchema = z.object({
  revenueAccountCode: z.string().min(1),
  amount: decimalAmount,
  moneyAccountId: uuid,
  createdByFounderId: uuid,
  entryDate: z.coerce.date().optional(),
  description: z.string().optional(),
});
export type RecordIncomeInput = z.infer<typeof RecordIncomeSchema>;

export const RecordTransferSchema = z
  .object({
    fromMoneyAccountId: uuid,
    toMoneyAccountId: uuid,
    amount: decimalAmount,
    createdByFounderId: uuid,
    entryDate: z.coerce.date().optional(),
  })
  .refine((data) => data.fromMoneyAccountId !== data.toMoneyAccountId, {
    message: 'Cannot transfer a Money Location to itself',
    path: ['toMoneyAccountId'],
  });
export type RecordTransferInput = z.infer<typeof RecordTransferSchema>;

export const RecordAssetConversionSchema = z.object({
  amount: decimalAmount,
  moneyAccountId: uuid,
  createdByFounderId: uuid,
  entryDate: z.coerce.date().optional(),
  /** Free-text description — Phase 1A has no Asset Register table yet
   * (Architecture §13 Company Asset Register is Phase 2); this only posts
   * the ledger-level "money became a non-cash asset" fact (Example F). */
  description: z.string().min(1, 'An asset conversion needs a description of what was bought'),
});
export type RecordAssetConversionInput = z.infer<typeof RecordAssetConversionSchema>;

const founderEquityActionSchema = z.object({
  founderId: uuid,
  amount: decimalAmount,
  moneyAccountId: uuid,
  createdByFounderId: uuid,
  entryDate: z.coerce.date().optional(),
});

export const InvestCapitalSchema = founderEquityActionSchema;
export type InvestCapitalInput = z.infer<typeof InvestCapitalSchema>;

export const ReturnCapitalSchema = founderEquityActionSchema;
export type ReturnCapitalInput = z.infer<typeof ReturnCapitalSchema>;

export const WithdrawProfitSchema = founderEquityActionSchema;
export type WithdrawProfitInput = z.infer<typeof WithdrawProfitSchema>;
