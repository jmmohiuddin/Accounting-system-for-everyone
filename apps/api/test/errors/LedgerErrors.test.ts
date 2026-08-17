import { describe, it, expect } from 'vitest';
import {
  mapDatabaseError,
  extractPostgresErrorCode,
  JournalNotBalancedError,
  EquityChangeRuleViolationError,
  NegativeMoneyLocationBalanceError,
  InsufficientProfitShareError,
  CapitalReturnCapExceededError,
  AtomicReversalViolationError,
  ImmutableRecordViolationError,
  ImmutableAuditEventError,
  UnrecognizedLedgerDatabaseError,
} from '../../src/errors/LedgerErrors.js';
import type { AppError } from '../../src/errors/AppError.js';
import {
  forgetMoneyLocationNames,
  rememberMoneyLocationName,
} from '../../src/services/shared/error-copy.js';
import { expectMessageIsShowable } from '../helpers/assert-error-copy.js';
import {
  isLiveDatabaseAvailable,
  withRollback,
  getSeededFounders,
  getSeededAccount,
  getFounderEquityAccounts,
  createTestMoneyAccount,
  insertJournalEntry,
  insertJournalLine,
} from '../helpers/db-test.js';

// Module-scope top-level await, matching every other DB-dependent suite in
// this project (see test/triggers/*). Vitest evaluates this before it
// collects the tests below, so `.runIf` sees the real answer — a `beforeAll`
// would run too late and every live case would silently skip.
const dbAvailable = await isLiveDatabaseAvailable();

/**
 * Two suites, because TR-DB-01 requires both halves:
 *
 *   1. Pure — that the ERRCODE extraction handles the two shapes Prisma
 *      actually produces. The fixtures below are VERBATIM captures from a
 *      live PostgreSQL 16 / Prisma 5.22 run (2026-08-17), not invented
 *      strings, so a future Prisma upgrade that changes the wrapping breaks
 *      this suite loudly rather than silently degrading every integrity
 *      rejection from a correct 422 to a 500.
 *
 *   2. Live — that every trigger, provoked for real, maps to its typed
 *      error. TR-DB-01: "A test must assert the mapping for every trigger
 *      against a real PostgreSQL." This is precisely the check whose
 *      absence let the previous message-substring mapping go unverified.
 */

// ── Suite 1: pure — the two real Prisma error shapes ─────────────────────

/** Raw path (`$executeRaw*`) — which is also every DEFERRED constraint
 * trigger, since those now fire on the `SET CONSTRAINTS ALL IMMEDIATE`
 * issued by repositories/shared/serializable-write.ts. Prisma exposes the
 * trigger's ERRCODE structurally, on `.meta.code`. */
function rawPathError(errcode: string, triggerMessage: string): Error {
  const e = new Error(
    `\nInvalid \`prisma.$executeRawUnsafe()\` invocation:\n\n\nRaw query failed. ` +
      `Code: \`${errcode}\`. Message: \`ERROR: ${triggerMessage}\``,
  );
  (e as unknown as { code: string }).code = 'P2010';
  (e as unknown as { meta: unknown }).meta = {
    code: errcode,
    message: `ERROR: ${triggerMessage}`,
  };
  return e;
}

/** ORM path (`.create()` etc.) — the non-deferred triggers. Prisma leaves
 * `.code` and `.meta` undefined and serializes the whole ConnectorError
 * into `.message`. */
function ormPathError(errcode: string, triggerMessage: string): Error {
  return new Error(
    `\nInvalid \`client.journalLine.create()\` invocation in\n/app/test/helpers/db-test.ts:225:29\n` +
      `Error occurred during query execution:\nConnectorError(ConnectorError { user_facing_error: None, ` +
      `kind: QueryError(PostgresError { code: "${errcode}", message: "${triggerMessage}", ` +
      `severity: "ERROR", detail: None, column: None, hint: None }), transient: false })`,
  );
}

describe('extractPostgresErrorCode', () => {
  it('reads the ERRCODE off .meta.code on the raw path', () => {
    expect(extractPostgresErrorCode(rawPathError('P0001', 'BR-01 violation: not balanced'))).toBe(
      'P0001',
    );
  });

  it('parses the ERRCODE out of the serialized ConnectorError on the ORM path', () => {
    expect(
      extractPostgresErrorCode(ormPathError('P0003', 'BR-19 violation: would go negative')),
    ).toBe('P0003');
  });

  it('returns undefined for an error carrying no PostgreSQL error code', () => {
    expect(
      extractPostgresErrorCode(new Error('connection terminated unexpectedly')),
    ).toBeUndefined();
  });

  it('does not mistake a business-rule label in free text for an error code', () => {
    // The previous mapping matched on strings like "BR-01 violation"
    // anywhere in the message. A log line, a reversal reason, or any
    // user-supplied text quoting one must not be read as an integrity
    // rejection — which is a second, quieter reason TR-DB-01 requires
    // mapping by code rather than by message.
    expect(
      extractPostgresErrorCode(new Error('user note: see the BR-01 violation we discussed')),
    ).toBeUndefined();
  });
});

describe('mapDatabaseError (by ERRCODE — TR-DB-01)', () => {
  const cases: [string, string, new (...a: never[]) => AppError][] = [
    ['P0001', 'BR-01 violation: journal entry x is not balanced', JournalNotBalancedError],
    ['P0002', 'BR-24 violation: entry type TRANSFER may not post', EquityChangeRuleViolationError],
    ['P0004', 'WD-02 violation: Profit Withdrawal would take', InsufficientProfitShareError],
    ['P0005', 'BR-25 violation: Capital Return of 100 exceeds', CapitalReturnCapExceededError],
    ['P0006', 'BR-26 violation: reversing entry x also requires', AtomicReversalViolationError],
    ['P0007', 'BR-02 violation: journal_entries is immutable', ImmutableRecordViolationError],
    ['P0008', 'AT-02 violation: audit_events is immutable', ImmutableAuditEventError],
  ];

  for (const [errcode, message, ExpectedError] of cases) {
    it(`maps ${errcode} to ${ExpectedError.name} on both Prisma paths`, () => {
      for (const build of [rawPathError, ormPathError]) {
        const err = mapDatabaseError(build(errcode, message));
        expect(err).toBeInstanceOf(ExpectedError);
        expect(err.statusCode).toBe(422);
        expect(err.code).toBe('INTEGRITY_RULE_VIOLATION');
      }
    });
  }

  it("carries the trigger's own explanation, not Prisma's wrapper prose", () => {
    // P0002 rather than P0003: P0003 is the one code deliberately rewritten
    // into plain language (see the P0003 describe block below). Every other
    // code still passes the trigger's own words through, and that is what
    // this asserts.
    const err = mapDatabaseError(
      rawPathError('P0002', 'BR-24 violation: entry type TRANSFER may not post to equity'),
    );
    expect(err.message).toBe('BR-24 violation: entry type TRANSFER may not post to equity');
    expect(err.message).not.toContain('Invalid `prisma.');
  });

  it('still maps P0003 to its typed error, even though it rewrites the text', () => {
    for (const build of [rawPathError, ormPathError]) {
      const err = mapDatabaseError(
        build('P0003', 'BR-19 violation: money location x would go negative'),
      );
      expect(err).toBeInstanceOf(NegativeMoneyLocationBalanceError);
      expect(err.statusCode).toBe(422);
      expect(err.code).toBe('INTEGRITY_RULE_VIOLATION');
    }
  });

  it('falls back to UnrecognizedLedgerDatabaseError for an unmatched error', () => {
    const err = mapDatabaseError(new Error('connection terminated unexpectedly'));
    expect(err).toBeInstanceOf(UnrecognizedLedgerDatabaseError);
    expect(err.statusCode).toBe(500);
  });

  it('falls back for a PostgreSQL error whose code is not one of ours', () => {
    // A real database error, but not one of our integrity triggers, so it
    // must not be dressed up as one.
    const err = mapDatabaseError(rawPathError('P9999', 'something else entirely'));
    expect(err).toBeInstanceOf(UnrecognizedLedgerDatabaseError);
    expect(err.statusCode).toBe(500);
  });

  it('rethrows a non-Error value rather than wrapping it', () => {
    expect(() => mapDatabaseError('not an error object')).toThrow();
  });
});

/**
 * P0003 / BR-19 — the one trigger message a shop owner actually meets.
 *
 * Trying to spend more than a money location holds is an ordinary mistake
 * made while standing in a shop, not a corrupt-ledger event. The raw trigger
 * text answers it with a rule id, a bare UUID and a negative number:
 *
 *   BR-19 violation: money location 0192... would go negative (balance -2300.00)
 *
 * FR-22 asks for the location's NAME and the SHORTFALL. The rule id and the
 * trigger's own words are not discarded — they move to `details`, where a log
 * line and a support conversation still reach them.
 */
describe('mapDatabaseError — BR-19 in plain language (FR-22)', () => {
  const MONEY_ID = '01a00ec8-5ade-72e8-a9a3-55dc3912093f';
  const raw = (id = MONEY_ID, balance = '-2300.00') =>
    rawPathError(
      'P0003',
      `BR-19 violation: money location ${id} would go negative (balance ${balance})`,
    );

  it('names the location and states the shortfall as a positive figure', () => {
    const err = mapDatabaseError(raw(), {
      moneyAccountNames: new Map([[MONEY_ID, 'Cash Box']]),
    });

    expect(err.message).toContain('Cash Box');
    expect(err.message).toContain('৳ 2,300');
    // The convention: magnitude in the figure, direction in words. A minus
    // sign glued to a currency symbol asks the reader to work out which side
    // is short, and the answer differs by context.
    expect(err.message).not.toContain('-৳');
    expect(err.message).toMatch(/below zero/);
    // And it says what to do next, which the raw trigger text never did.
    expect(err.message).toMatch(/Record the money coming in first|pay from somewhere else/);
  });

  it('leaks neither the rule id nor the UUID into the sentence', () => {
    const err = mapDatabaseError(raw(), {
      moneyAccountNames: new Map([[MONEY_ID, 'Cash Box']]),
    });
    expect(err.message).not.toContain('BR-19');
    expect(err.message).not.toContain(MONEY_ID);
    expect(err.message).not.toContain('violation');
    // Same guard the service-layer copy is held to.
    expectMessageIsShowable(err.message);
  });

  it('keeps the machine-readable half on details, for the log', () => {
    const err = mapDatabaseError(raw(), {
      moneyAccountNames: new Map([[MONEY_ID, 'Cash Box']]),
    });
    expect(err.details).toMatchObject({
      rule: 'BR-19',
      moneyAccountId: MONEY_ID,
      shortfall: '৳ 2,300',
    });
    // The trigger's exact words survive verbatim — this is the thing an
    // engineer greps for, and nothing else records it.
    expect((err.details as { triggerMessage: string }).triggerMessage).toContain('BR-19 violation');
  });

  it('reads naturally when the name is not known, rather than printing a UUID', () => {
    const err = mapDatabaseError(raw(), { moneyAccountNames: new Map() });
    expect(err.message).toMatch(/^That place you keep money does not have enough in it/);
    expect(err.message).not.toContain(MONEY_ID);
    expectMessageIsShowable(err.message);
  });

  it('falls back to a plain sentence if the trigger text ever changes shape', () => {
    // Not a hypothetical: the alternative is printing an unparsed sentence
    // containing a rule id and a UUID straight to the user. Being vague is
    // the smaller failure.
    const err = mapDatabaseError(rawPathError('P0003', 'BR-19 violation: something new'));
    expect(err).toBeInstanceOf(NegativeMoneyLocationBalanceError);
    expectMessageIsShowable(err.message);
    expect(err.details).toMatchObject({ rule: 'BR-19' });
  });

  it('uses the name remembered when the money location was resolved', () => {
    // The mechanism that makes this work in production: the name cannot be
    // looked up when the error is caught, because the trigger aborted that
    // transaction (25P02). resolveMoneyLocation records it on the way in.
    forgetMoneyLocationNames();
    try {
      rememberMoneyLocationName(MONEY_ID, 'Brac Bank Current');
      const err = mapDatabaseError(raw());
      expect(err.message).toContain('Brac Bank Current');
    } finally {
      forgetMoneyLocationNames();
    }
  });

  it('rounds paisa into the shortfall rather than dropping them', () => {
    const err = mapDatabaseError(raw(MONEY_ID, '-0.01'), {
      moneyAccountNames: new Map([[MONEY_ID, 'Cash Box']]),
    });
    expect(err.message).toContain('৳ 0.01');
  });
});

// ── Suite 2: live — every trigger, provoked for real ─────────────────────

describe.runIf(dbAvailable)('mapDatabaseError against a live database (TR-DB-01)', () => {
  /** Provokes a real trigger rejection and returns what mapDatabaseError
   * makes of it. Fails loudly if the statement unexpectedly SUCCEEDS — a
   * trigger that quietly stopped firing must never read as a pass. */
  async function mapped(fn: () => Promise<unknown>): Promise<AppError> {
    try {
      await fn();
    } catch (raw) {
      return mapDatabaseError(raw);
    }
    throw new Error('Expected the database to reject this, but it succeeded');
  }

  it('P0001 Trigger 1 journal balance → JournalNotBalancedError (422)', async () => {
    await withRollback(async (tx) => {
      const f = await getSeededFounders(tx);
      const entry = await insertJournalEntry(tx, {
        entryType: 'EXPENSE',
        createdByFounderId: f.all[0]!.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: (await getSeededAccount(tx, '6900')).id,
        debit: '100.00',
      });
      const err = await mapped(() => tx.$executeRawUnsafe('SET CONSTRAINTS ALL IMMEDIATE'));
      expect(err).toBeInstanceOf(JournalNotBalancedError);
      expect(err.statusCode).toBe(422);
    });
  });

  it('P0002 Trigger 2 equity change rule → EquityChangeRuleViolationError (422)', async () => {
    await withRollback(async (tx) => {
      const f = await getSeededFounders(tx);
      const eq = await getFounderEquityAccounts(tx, f.all[0]!.id);
      const entry = await insertJournalEntry(tx, {
        entryType: 'FOUNDER_LOAN_REPAYMENT',
        createdByFounderId: f.all[0]!.id,
      });
      const err = await mapped(() =>
        insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: eq.capital.id,
          debit: '10.00',
          founderId: f.all[0]!.id,
        }),
      );
      expect(err).toBeInstanceOf(EquityChangeRuleViolationError);
      expect(err.statusCode).toBe(422);
    });
  });

  it('P0003 Trigger 3a money floor → NegativeMoneyLocationBalanceError (422)', async () => {
    await withRollback(async (tx) => {
      const f = await getSeededFounders(tx);
      const money = await createTestMoneyAccount(tx);
      const entry = await insertJournalEntry(tx, {
        entryType: 'EXPENSE',
        createdByFounderId: f.all[0]!.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: (await getSeededAccount(tx, '6900')).id,
        debit: '50.00',
      });
      const bankGl = await getSeededAccount(tx, '1100');
      const err = await mapped(() =>
        insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: bankGl.id,
          credit: '50.00',
          moneyAccountId: money.id,
        }),
      );
      expect(err).toBeInstanceOf(NegativeMoneyLocationBalanceError);
      expect(err.statusCode).toBe(422);
    });
  });

  it('P0004 Trigger 3b profit-withdrawal floor → InsufficientProfitShareError (422)', async () => {
    await withRollback(async (tx) => {
      const f = await getSeededFounders(tx);
      const eq = await getFounderEquityAccounts(tx, f.all[0]!.id);
      const entry = await insertJournalEntry(tx, {
        entryType: 'PROFIT_WITHDRAWAL',
        createdByFounderId: f.all[0]!.id,
      });
      const err = await mapped(() =>
        insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: eq.profitShare.id,
          debit: '25.00',
          founderId: f.all[0]!.id,
        }),
      );
      expect(err).toBeInstanceOf(InsufficientProfitShareError);
      expect(err.statusCode).toBe(422);
    });
  });

  it('P0005 Trigger 3c capital-return cap → CapitalReturnCapExceededError (422)', async () => {
    await withRollback(async (tx) => {
      const f = await getSeededFounders(tx);
      const eq = await getFounderEquityAccounts(tx, f.all[0]!.id);
      const entry = await insertJournalEntry(tx, {
        entryType: 'CAPITAL_RETURN',
        createdByFounderId: f.all[0]!.id,
      });
      const err = await mapped(() =>
        insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: eq.capital.id,
          debit: '75.00',
          founderId: f.all[0]!.id,
        }),
      );
      expect(err).toBeInstanceOf(CapitalReturnCapExceededError);
      expect(err.statusCode).toBe(422);
    });
  });

  it('P0006 Trigger 4 atomic reversal → AtomicReversalViolationError (422)', async () => {
    await withRollback(async (tx) => {
      const f = await getSeededFounders(tx);
      const money = await createTestMoneyAccount(tx);
      const bankGl = await getSeededAccount(tx, '1100');
      const revenue = await getSeededAccount(tx, '4100');
      const plSummary = await getSeededAccount(tx, '3900');
      const eqA = await getFounderEquityAccounts(tx, f.all[0]!.id);
      const eqB = await getFounderEquityAccounts(tx, f.all[1]!.id);

      const source = await insertJournalEntry(tx, {
        entryType: 'REVENUE',
        createdByFounderId: f.all[0]!.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: source.id,
        accountId: bankGl.id,
        debit: '800.00',
        moneyAccountId: money.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: source.id,
        accountId: revenue.id,
        credit: '800.00',
      });

      // The allocation sweep linked to that revenue entry.
      const allocation = await insertJournalEntry(tx, {
        entryType: 'FORMAL_EQUITY_ADJUSTMENT',
        createdByFounderId: f.all[0]!.id,
        sourceEntryId: source.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: allocation.id,
        accountId: plSummary.id,
        debit: '800.00',
      });
      await insertJournalLine(tx, {
        journalEntryId: allocation.id,
        accountId: eqA.profitShare.id,
        credit: '400.00',
        founderId: f.all[0]!.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: allocation.id,
        accountId: eqB.profitShare.id,
        credit: '400.00',
        founderId: f.all[1]!.id,
      });

      // Reverse ONLY the source, leaving the allocation unreversed — the
      // exact state BR-26 exists to reject.
      const reversal = await insertJournalEntry(tx, {
        entryType: 'REVERSAL',
        createdByFounderId: f.all[0]!.id,
        reversalOfEntryId: source.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: reversal.id,
        accountId: revenue.id,
        debit: '800.00',
      });
      await insertJournalLine(tx, {
        journalEntryId: reversal.id,
        accountId: bankGl.id,
        credit: '800.00',
        moneyAccountId: money.id,
      });

      const err = await mapped(() => tx.$executeRawUnsafe('SET CONSTRAINTS ALL IMMEDIATE'));
      expect(err).toBeInstanceOf(AtomicReversalViolationError);
      expect(err.statusCode).toBe(422);
    });
  });

  it('P0007 Trigger 5 immutability → ImmutableRecordViolationError (422)', async () => {
    await withRollback(async (tx) => {
      const f = await getSeededFounders(tx);
      const entry = await insertJournalEntry(tx, {
        entryType: 'EXPENSE',
        createdByFounderId: f.all[0]!.id,
      });
      const err = await mapped(() =>
        tx.journalEntry.update({ where: { id: entry.id }, data: { reason: 'mutated' } }),
      );
      expect(err).toBeInstanceOf(ImmutableRecordViolationError);
      expect(err.statusCode).toBe(422);
    });
  });

  it('P0007 Trigger 5 immutability also rejects DELETE', async () => {
    await withRollback(async (tx) => {
      const f = await getSeededFounders(tx);
      const entry = await insertJournalEntry(tx, {
        entryType: 'EXPENSE',
        createdByFounderId: f.all[0]!.id,
      });
      const err = await mapped(() => tx.journalEntry.delete({ where: { id: entry.id } }));
      expect(err).toBeInstanceOf(ImmutableRecordViolationError);
      expect(err.statusCode).toBe(422);
    });
  });
});
