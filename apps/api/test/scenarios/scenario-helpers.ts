import { Prisma, type JournalEntry } from '@prisma/client';
import {
  createTestMoneyAccount,
  getFounderEquityAccounts,
  getSeededAccount,
  getSeededFounders,
  insertJournalEntry,
  insertJournalLine,
} from '../helpers/db-test.js';

/**
 * VERIFICATION-ONLY scenario construction helpers.
 *
 * These are NOT the production Service Layer (11-step pipeline, Step 4 —
 * not yet built as of Phase 1A). They exist solely so the Scenario Test
 * Library (test/scenarios/*.test.ts) can construct realistic, correctly-
 * shaped Nimikh journal entries to verify the Ledger Verification Engine
 * and the triggers against recognizable business situations, rather than
 * only against abstract low-level cases. When the real Service Layer is
 * built in a later phase, it will supersede this file for anything
 * business-facing; this file must never be imported from src/.
 *
 * Every function takes a ScenarioContext (money account + seeded founders
 * + the transactional client) and returns the JournalEntry it posted, so
 * callers can chain scenarios and assert on resulting balances via
 * src/verification/balance-utils.ts.
 */

export interface ScenarioContext {
  tx: Prisma.TransactionClient;
  maruf: { id: string; name: string };
  mohiuddin: { id: string; name: string };
  moneyAccountId: string;
}

export async function buildScenarioContext(tx: Prisma.TransactionClient): Promise<ScenarioContext> {
  const { maruf, mohiuddin } = await getSeededFounders(tx);
  const money = await createTestMoneyAccount(tx, { name: 'Scenario Test Bank' });
  return { tx, maruf, mohiuddin, moneyAccountId: money.id };
}

/** Scenario 1/2 — a founder contributes personal cash into the company as Capital. */
export async function founderInvests(
  ctx: ScenarioContext,
  founderId: string,
  amount: string,
): Promise<JournalEntry> {
  const bank = await getSeededAccount(ctx.tx, '1100');
  const { capital } = await getFounderEquityAccounts(ctx.tx, founderId);

  const entry = await insertJournalEntry(ctx.tx, {
    entryType: 'CAPITAL_CONTRIBUTION',
    createdByFounderId: founderId,
    reason: 'Founder capital contribution',
  });
  await insertJournalLine(ctx.tx, {
    journalEntryId: entry.id,
    accountId: bank.id,
    debit: amount,
    moneyAccountId: ctx.moneyAccountId,
    // NO `founderId` here. 1100 is a business-wide account — the bank does
    // not belong to an owner — and Equity Engine tags only the EQUITY line
    // (equity-engine.service.ts:77). This fixture used to tag both, which
    // made an account-scoped read and an owner-scoped read of the same
    // posting attribute the money to different people. Who *performed* the
    // contribution is already recorded on the entry's `createdByFounderId`;
    // a line's `founderId` answers the different question of whose equity
    // this is.
  });
  await insertJournalLine(ctx.tx, {
    journalEntryId: entry.id,
    accountId: capital.id,
    credit: amount,
    founderId,
  });
  return entry;
}

/** Scenario 3/4 — a routine operating expense paid directly from the money account. */
export async function payExpense(
  ctx: ScenarioContext,
  founderId: string,
  expenseAccountCode: string,
  amount: string,
  reason: string,
): Promise<JournalEntry> {
  const bank = await getSeededAccount(ctx.tx, '1100');
  const expense = await getSeededAccount(ctx.tx, expenseAccountCode);

  const entry = await insertJournalEntry(ctx.tx, {
    entryType: 'EXPENSE',
    createdByFounderId: founderId,
    reason,
  });
  await insertJournalLine(ctx.tx, {
    journalEntryId: entry.id,
    accountId: expense.id,
    debit: amount,
  });
  await insertJournalLine(ctx.tx, {
    journalEntryId: entry.id,
    accountId: bank.id,
    credit: amount,
    moneyAccountId: ctx.moneyAccountId,
  });
  return entry;
}

/** Scenario 5 — a client pays in advance, before any work is recognized as earned. */
export async function receiveClientAdvance(
  ctx: ScenarioContext,
  founderId: string,
  amount: string,
): Promise<JournalEntry> {
  const bank = await getSeededAccount(ctx.tx, '1100');
  const deferredRevenue = await getSeededAccount(ctx.tx, '2200');

  const entry = await insertJournalEntry(ctx.tx, {
    entryType: 'REVENUE',
    createdByFounderId: founderId,
    reason: 'Client advance payment received',
  });
  await insertJournalLine(ctx.tx, {
    journalEntryId: entry.id,
    accountId: bank.id,
    debit: amount,
    moneyAccountId: ctx.moneyAccountId,
  });
  await insertJournalLine(ctx.tx, {
    journalEntryId: entry.id,
    accountId: deferredRevenue.id,
    credit: amount,
  });
  return entry;
}

/** Scenario 6 — the client pays the remaining balance on project completion; new cash, newly-earned revenue. */
export async function receiveClientFinalPayment(
  ctx: ScenarioContext,
  founderId: string,
  amount: string,
): Promise<JournalEntry> {
  const bank = await getSeededAccount(ctx.tx, '1100');
  const revenue = await getSeededAccount(ctx.tx, '4100');

  const entry = await insertJournalEntry(ctx.tx, {
    entryType: 'REVENUE',
    createdByFounderId: founderId,
    reason: 'Client final payment on project completion',
  });
  await insertJournalLine(ctx.tx, {
    journalEntryId: entry.id,
    accountId: bank.id,
    debit: amount,
    moneyAccountId: ctx.moneyAccountId,
  });
  await insertJournalLine(ctx.tx, {
    journalEntryId: entry.id,
    accountId: revenue.id,
    credit: amount,
  });
  return entry;
}

export interface ProfitAllocationResult {
  entry: JournalEntry;
  marufShare: string;
  mohiuddinShare: string;
}

/**
 * Scenario 7 — net profit swept 50/50 into each founder's Profit Share
 * (Architecture §6.2, fixed 50/50 ownership). If the total has an odd
 * paisa that doesn't split evenly, the extra 0.01 goes to Retained
 * Earnings (3300) — AR-09.
 */
export async function allocateProfit(
  ctx: ScenarioContext,
  totalProfit: string,
): Promise<ProfitAllocationResult> {
  const pAndL = await getSeededAccount(ctx.tx, '3900');
  const retainedEarnings = await getSeededAccount(ctx.tx, '3300');
  const { profitShare: marufShareAccount } = await getFounderEquityAccounts(ctx.tx, ctx.maruf.id);
  const { profitShare: mohiuddinShareAccount } = await getFounderEquityAccounts(
    ctx.tx,
    ctx.mohiuddin.id,
  );

  const total = new Prisma.Decimal(totalProfit);
  const half = total.dividedBy(2).toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN);
  const remainder = total.minus(half).minus(half); // 0 or 0.01

  const entry = await insertJournalEntry(ctx.tx, {
    entryType: 'FORMAL_EQUITY_ADJUSTMENT',
    createdByFounderId: ctx.maruf.id,
    reason: 'Profit allocation — 50/50 split',
  });
  await insertJournalLine(ctx.tx, {
    journalEntryId: entry.id,
    accountId: pAndL.id,
    debit: total.toFixed(2),
  });
  await insertJournalLine(ctx.tx, {
    journalEntryId: entry.id,
    accountId: marufShareAccount.id,
    credit: half.toFixed(2),
    founderId: ctx.maruf.id,
  });
  await insertJournalLine(ctx.tx, {
    journalEntryId: entry.id,
    accountId: mohiuddinShareAccount.id,
    credit: half.toFixed(2),
    founderId: ctx.mohiuddin.id,
  });
  if (!remainder.isZero()) {
    await insertJournalLine(ctx.tx, {
      journalEntryId: entry.id,
      accountId: retainedEarnings.id,
      credit: remainder.toFixed(2),
    });
  }

  return { entry, marufShare: half.toFixed(2), mohiuddinShare: half.toFixed(2) };
}

/** Scenario 8 — a founder withdraws already-allocated profit as personal cash. */
export async function withdrawProfit(
  ctx: ScenarioContext,
  founderId: string,
  amount: string,
): Promise<JournalEntry> {
  const bank = await getSeededAccount(ctx.tx, '1100');
  const { profitShare } = await getFounderEquityAccounts(ctx.tx, founderId);

  const entry = await insertJournalEntry(ctx.tx, {
    entryType: 'PROFIT_WITHDRAWAL',
    createdByFounderId: founderId,
    reason: 'Founder profit withdrawal',
  });
  await insertJournalLine(ctx.tx, {
    journalEntryId: entry.id,
    accountId: bank.id,
    credit: amount,
    moneyAccountId: ctx.moneyAccountId,
    // NO `founderId` — see the capital-contribution helper above. The money
    // leaving the bank is the business's; only the Profit Share line below
    // belongs to an owner.
  });
  await insertJournalLine(ctx.tx, {
    journalEntryId: entry.id,
    accountId: profitShare.id,
    debit: amount,
    founderId,
  });
  return entry;
}

/** Scenario 9 — a founder withdraws part of their original Capital contribution. */
export async function returnCapital(
  ctx: ScenarioContext,
  founderId: string,
  amount: string,
): Promise<JournalEntry> {
  const bank = await getSeededAccount(ctx.tx, '1100');
  const { capital } = await getFounderEquityAccounts(ctx.tx, founderId);

  const entry = await insertJournalEntry(ctx.tx, {
    entryType: 'CAPITAL_RETURN',
    createdByFounderId: founderId,
    reason: 'Founder capital return',
  });
  await insertJournalLine(ctx.tx, {
    journalEntryId: entry.id,
    accountId: bank.id,
    credit: amount,
    moneyAccountId: ctx.moneyAccountId,
    // NO `founderId` — see the capital-contribution helper above. Only the
    // Capital line below belongs to an owner.
  });
  await insertJournalLine(ctx.tx, {
    journalEntryId: entry.id,
    accountId: capital.id,
    debit: amount,
    founderId,
  });
  return entry;
}

/**
 * Scenario 10 — corrects a mistaken entry by posting its exact opposite as
 * a REVERSAL (Architecture: corrections are always a new entry, never an
 * UPDATE/DELETE — Trigger 5 makes that a database guarantee). Only
 * supports reversing simple two-line entries (which is all the other
 * helpers in this file produce); does not handle atomic-reversal chains —
 * see test/triggers/trigger-4-atomic-reversal.test.ts for that.
 */
export async function reverseEntry(
  ctx: ScenarioContext,
  founderId: string,
  original: JournalEntry,
  reason: string,
): Promise<JournalEntry> {
  const originalLines = await ctx.tx.journalLine.findMany({
    where: { journalEntryId: original.id },
  });

  const reversal = await insertJournalEntry(ctx.tx, {
    entryType: 'REVERSAL',
    createdByFounderId: founderId,
    reason,
    reversalOfEntryId: original.id,
  });
  for (const line of originalLines) {
    await insertJournalLine(ctx.tx, {
      journalEntryId: reversal.id,
      accountId: line.accountId,
      // Swapped: a reversal is the original entry's exact mirror image.
      debit: line.credit.toFixed(2),
      credit: line.debit.toFixed(2),
      moneyAccountId: line.moneyAccountId ?? undefined,
      founderId: line.founderId ?? undefined,
    });
  }
  return reversal;
}
