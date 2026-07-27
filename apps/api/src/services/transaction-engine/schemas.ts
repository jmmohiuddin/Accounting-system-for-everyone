import { z } from 'zod';

/**
 * Validation schemas for every founder-facing action Transaction Engine
 * accepts (Architecture §28 UX-03's action list, scoped to what Phase 1A's
 * core-ledger-only schema can post: Record Income, Record Expense, Move
 * Money, Invest Capital, Withdraw Profit, Return Capital). Pure,
 * DB-independent — see schemas.test.ts.
 *
 * "Buy/Record Asset" used to live here as a standalone RecordAssetConversionSchema
 * (Phase 1A, before the Asset Register existed) — removed as of Company Asset
 * Register (Architecture §13, founder decision 2026-07-27): every acquisition
 * now goes exclusively through AssetRegisterService.acquireAsset, atomically
 * with its own Asset Register row, so the ledger and register can never
 * diverge. The ASSET_CONVERSION journal entry TYPE this schema used to post
 * still exists and is still produced — just from that one atomic path now.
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

/**
 * Business Layer wrappers (2026-07-16 two-layer module architecture
 * decision, DECISIONS.md) — Subscription/Vendor/Client Payment. Phase 1A
 * has no Vendor/Client/Subscription tables yet (Phase 2 scope); each of
 * these carries a free-text name that becomes a real domain-model relation
 * in Phase 2 without the underlying accounting behavior ever changing —
 * these schemas validate the Business Layer's input shape only, they never
 * construct a journal line themselves (see transaction-engine.service.ts).
 */

const DEFAULT_SUBSCRIPTION_CATEGORY_CODE = '6200'; // Tooling & Subscriptions

export const RecordSubscriptionPaymentSchema = z.object({
  subscriptionName: z.string().min(1, 'A subscription payment needs the subscription/tool name'),
  categoryAccountCode: z.string().min(1).default(DEFAULT_SUBSCRIPTION_CATEGORY_CODE),
  amount: decimalAmount,
  moneyAccountId: uuid,
  createdByFounderId: uuid,
  entryDate: z.coerce.date().optional(),
});
export type RecordSubscriptionPaymentInput = z.input<typeof RecordSubscriptionPaymentSchema>;

export const RecordVendorPaymentSchema = z.object({
  vendorName: z.string().min(1, 'A vendor payment needs the vendor name'),
  categoryAccountCode: z.string().min(1),
  amount: decimalAmount,
  moneyAccountId: uuid,
  createdByFounderId: uuid,
  entryDate: z.coerce.date().optional(),
});
export type RecordVendorPaymentInput = z.infer<typeof RecordVendorPaymentSchema>;

export const RecordClientPaymentSchema = z.object({
  clientName: z.string().min(1, 'A client payment needs the client name'),
  revenueAccountCode: z.string().min(1),
  amount: decimalAmount,
  moneyAccountId: uuid,
  createdByFounderId: uuid,
  entryDate: z.coerce.date().optional(),
});
export type RecordClientPaymentInput = z.infer<typeof RecordClientPaymentSchema>;
