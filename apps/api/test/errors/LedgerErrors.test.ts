import { describe, it, expect } from 'vitest';
import {
  mapDatabaseError,
  JournalNotBalancedError,
  EquityChangeRuleViolationError,
  NegativeMoneyLocationBalanceError,
  InsufficientProfitShareError,
  CapitalReturnCapExceededError,
  AtomicReversalViolationError,
  ImmutableRecordViolationError,
  UnrecognizedLedgerDatabaseError,
} from '../../src/errors/LedgerErrors.js';

/**
 * Pure, DB-independent — proves the message-matching logic itself is
 * correct. Does NOT prove Prisma actually surfaces trigger errors this way
 * against a live database; that confirmation happens in Phase 1A Step 3
 * (see the long comment on mapDatabaseError).
 */
describe('mapDatabaseError', () => {
  it('maps a BR-01 (Journal Balance) message to JournalNotBalancedError', () => {
    const err = mapDatabaseError(new Error('BR-01 violation: journal entry x is not balanced'));
    expect(err).toBeInstanceOf(JournalNotBalancedError);
    expect(err.statusCode).toBe(422);
    expect(err.code).toBe('INTEGRITY_RULE_VIOLATION');
  });

  it('maps a BR-24 (Equity Change Rule) message to EquityChangeRuleViolationError', () => {
    const err = mapDatabaseError(new Error('BR-24 violation: entry type TRANSFER may not post'));
    expect(err).toBeInstanceOf(EquityChangeRuleViolationError);
  });

  it('maps a BR-19 (money location negative) message to NegativeMoneyLocationBalanceError', () => {
    const err = mapDatabaseError(new Error('BR-19 violation: money location x would go negative'));
    expect(err).toBeInstanceOf(NegativeMoneyLocationBalanceError);
  });

  it('maps a WD-02 (profit withdrawal negative) message to InsufficientProfitShareError', () => {
    const err = mapDatabaseError(new Error('WD-02 violation: Profit Withdrawal would take'));
    expect(err).toBeInstanceOf(InsufficientProfitShareError);
  });

  it('maps a BR-25 (capital return cap) message to CapitalReturnCapExceededError', () => {
    const err = mapDatabaseError(new Error('BR-25 violation: Capital Return of 100 exceeds'));
    expect(err).toBeInstanceOf(CapitalReturnCapExceededError);
  });

  it('maps a BR-26 (atomic reversal) message to AtomicReversalViolationError', () => {
    const err = mapDatabaseError(new Error('BR-26 violation: reversing entry x also requires'));
    expect(err).toBeInstanceOf(AtomicReversalViolationError);
  });

  it('maps a BR-02 (immutability) message to ImmutableRecordViolationError', () => {
    const err = mapDatabaseError(new Error('BR-02 violation: journal_entries is immutable'));
    expect(err).toBeInstanceOf(ImmutableRecordViolationError);
  });

  it('falls back to UnrecognizedLedgerDatabaseError for an unmatched message', () => {
    const err = mapDatabaseError(new Error('connection terminated unexpectedly'));
    expect(err).toBeInstanceOf(UnrecognizedLedgerDatabaseError);
    expect(err.statusCode).toBe(500);
  });

  it('rethrows a non-Error value rather than wrapping it', () => {
    expect(() => mapDatabaseError('not an error object')).toThrow();
  });
});
