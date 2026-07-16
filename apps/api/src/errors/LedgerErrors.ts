import { AppError, IntegrityRuleViolationError } from './AppError.js';

/**
 * One typed error per ledger integrity trigger (apps/api/prisma/triggers.sql)
 * — the six triggers are the authoritative enforcement; these classes exist
 * only so application code (Journal Posting Service, and everything built
 * on top of it) can catch a specific, named failure instead of a raw
 * database error string. Never re-implement the underlying rule here — the
 * trigger is the single source of truth for whether an action is allowed
 * (Development Specification "never duplicate financial logic").
 *
 * Trigger/code mapping (Development Specification, "Trigger Numbering"):
 *   P0001  Trigger 1  Journal Balance              (BR-01)
 *   P0002  Trigger 2  Equity Change Rule            (BR-24)
 *   P0003  Trigger 3a Money Location negative       (BR-19)
 *   P0004  Trigger 3b Profit Withdrawal negative    (WD-02)
 *   P0005  Trigger 3c Capital Return cap exceeded   (BR-25)
 *   P0006  Trigger 4  Atomic Reversal violation     (BR-26)
 *   P0007  Trigger 5  Immutability violation        (BR-02)
 * Trigger 6 (Reference Number Assignment) never raises — it always succeeds
 * by construction, so it has no corresponding error class.
 */

export class JournalNotBalancedError extends IntegrityRuleViolationError {
  constructor(message: string, details?: unknown) {
    super(message, details);
    this.name = 'JournalNotBalancedError';
  }
}

export class EquityChangeRuleViolationError extends IntegrityRuleViolationError {
  constructor(message: string, details?: unknown) {
    super(message, details);
    this.name = 'EquityChangeRuleViolationError';
  }
}

export class NegativeMoneyLocationBalanceError extends IntegrityRuleViolationError {
  constructor(message: string, details?: unknown) {
    super(message, details);
    this.name = 'NegativeMoneyLocationBalanceError';
  }
}

export class InsufficientProfitShareError extends IntegrityRuleViolationError {
  constructor(message: string, details?: unknown) {
    super(message, details);
    this.name = 'InsufficientProfitShareError';
  }
}

export class CapitalReturnCapExceededError extends IntegrityRuleViolationError {
  constructor(message: string, details?: unknown) {
    super(message, details);
    this.name = 'CapitalReturnCapExceededError';
  }
}

export class AtomicReversalViolationError extends IntegrityRuleViolationError {
  constructor(message: string, details?: unknown) {
    super(message, details);
    this.name = 'AtomicReversalViolationError';
  }
}

export class ImmutableRecordViolationError extends IntegrityRuleViolationError {
  constructor(message: string, details?: unknown) {
    super(message, details);
    this.name = 'ImmutableRecordViolationError';
  }
}

/**
 * A database-level integrity failure that couldn't be matched to a known
 * trigger message — deliberately distinct from the six named errors above
 * so a caller can tell "the ledger rejected this for a KNOWN reason" apart
 * from "something failed and we don't yet recognize why." Should be rare;
 * if this ever fires in practice it's worth adding a proper mapping.
 */
export class UnrecognizedLedgerDatabaseError extends AppError {
  constructor(message: string, details?: unknown) {
    super({ message, statusCode: 500, code: 'UNRECOGNIZED_LEDGER_DB_ERROR', details });
  }
}

interface TriggerMapping {
  /** Substring that appears in the trigger's own RAISE EXCEPTION message
   * (apps/api/prisma/triggers.sql) — matched against the raw error text
   * rather than a Postgres error code, since exactly how Prisma surfaces a
   * trigger-raised exception from a normal (non-raw) `.create()` call has
   * not yet been empirically confirmed against a live database (Phase 1A
   * Step 3 will confirm this — see the note on mapDatabaseError below). The
   * message text is guaranteed stable because triggers.sql writes it. */
  messageContains: string;
  build: (message: string) => AppError;
}

const TRIGGER_MAPPINGS: TriggerMapping[] = [
  {
    messageContains: 'BR-01 violation',
    build: (m) => new JournalNotBalancedError(m),
  },
  {
    messageContains: 'BR-24 violation',
    build: (m) => new EquityChangeRuleViolationError(m),
  },
  {
    messageContains: 'BR-19 violation',
    build: (m) => new NegativeMoneyLocationBalanceError(m),
  },
  {
    messageContains: 'WD-02 violation',
    build: (m) => new InsufficientProfitShareError(m),
  },
  {
    messageContains: 'BR-25 violation',
    build: (m) => new CapitalReturnCapExceededError(m),
  },
  {
    messageContains: 'BR-26 violation',
    build: (m) => new AtomicReversalViolationError(m),
  },
  {
    messageContains: 'BR-02 violation',
    build: (m) => new ImmutableRecordViolationError(m),
  },
];

/**
 * Translates a caught database error into a typed ledger error, by matching
 * the trigger's own RAISE EXCEPTION message text (each one is unique and
 * stable — see triggers.sql). Falls back to UnrecognizedLedgerDatabaseError
 * for anything that doesn't match a known trigger message, and rethrows
 * anything that isn't an Error at all (a non-Error throw is a bug
 * elsewhere, not a ledger integrity finding).
 *
 * IMPORTANT — not yet empirically verified: this project's own standing
 * rule is to never trust an unverified code path in a financial system
 * (see apps/api/src/lib/id.ts's UUIDv7 story, and DECISIONS.md). Exactly
 * how Prisma's query engine surfaces a Postgres trigger-raised exception
 * (PrismaClientUnknownRequestError vs. PrismaClientKnownRequestError, and
 * whether the ERRCODE/message land on `.message` vs. `.meta`) has not been
 * confirmed against a live database yet. This function is written
 * defensively (matches on message content, which triggers.sql guarantees
 * contains one of the strings above regardless of how Prisma wraps it) but
 * MUST be exercised against real trigger violations in Phase 1A Step 3 —
 * every trigger test suite (apps/api/test/triggers/) already causes each of
 * these seven violations, so confirming this mapping is a natural
 * byproduct of those tests passing, not extra work.
 */
export function mapDatabaseError(error: unknown): AppError {
  if (!(error instanceof Error)) {
    throw error;
  }

  const message = error.message;
  for (const mapping of TRIGGER_MAPPINGS) {
    if (message.includes(mapping.messageContains)) {
      return mapping.build(message);
    }
  }

  return new UnrecognizedLedgerDatabaseError(
    'A database error occurred while posting to the ledger, and it did not match any known ' +
      'trigger violation message. Treat as a potential integrity finding, not a routine failure.',
    { originalMessage: message },
  );
}
