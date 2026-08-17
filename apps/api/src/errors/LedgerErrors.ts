import { AppError, IntegrityRuleViolationError } from './AppError.js';
// Import direction is errors → services/shared, which is the opposite of the
// usual flow. It is safe and deliberate: `error-copy.ts` imports NOTHING, so
// there is no cycle, and the alternative — a second copy of the ৳ convention
// living in `lib/` — is how the two drift apart. Moving the module would mean
// editing chart-of-accounts-service, which another agent owns.
import { formatTaka, knownMoneyLocationNames } from '../services/shared/error-copy.js';

/**
 * One typed error per ledger integrity trigger — the triggers are the
 * authoritative enforcement; these classes exist only so application code
 * (Journal Posting Service, and everything built on top of it) can catch a
 * specific, named failure instead of a raw database error string. Never
 * re-implement the underlying rule here — the trigger is the single source
 * of truth for whether an action is allowed (Development Specification
 * "never duplicate financial logic").
 *
 * The triggers live in the applied migrations, NOT in prisma/triggers.sql.
 * Verified against the live database 2026-08-17 (Roadmap item 0.1): all
 * nine triggers are present and enabled in `pg_trigger`, and every ERRCODE
 * below is raised by an applied migration.
 *
 * Trigger / ERRCODE mapping:
 *   P0001  Trigger 1  Journal Balance              (BR-01)  deferred
 *   P0002  Trigger 2  Equity Change Rule           (BR-24)
 *   P0003  Trigger 3a Money Location negative      (BR-19)
 *   P0004  Trigger 3b Profit Withdrawal negative   (WD-02)
 *   P0005  Trigger 3c Capital Return cap exceeded  (BR-25)
 *   P0006  Trigger 4  Atomic Reversal violation    (BR-26)  deferred
 *   P0007  Trigger 5  Immutability violation       (BR-02)
 *   P0008  Trigger 7  Audit Event immutability     (AT-02)
 *   P0009  Trigger 10 Fiscal period lock            (PL-01/PL-02)
 * Triggers 6, 8 and 9 (reference / invoice / bill number assignment) never
 * raise — they always succeed by construction — so they have no error class.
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

export class ImmutableAuditEventError extends IntegrityRuleViolationError {
  constructor(message: string, details?: unknown) {
    super(message, details);
    this.name = 'ImmutableAuditEventError';
  }
}

/**
 * Trigger 10 (N-FOS numbering) / T-07 (Document 3 numbering) — a posting was
 * attempted into a CLOSED or LOCKED fiscal period, or an ordinary business
 * posting was attempted into a period that is CLOSING. Invariant INV-14.
 */
export class FiscalPeriodLockedError extends IntegrityRuleViolationError {
  constructor(message: string, details?: unknown) {
    super(message, details);
    this.name = 'FiscalPeriodLockedError';
  }
}

/**
 * A database-level integrity failure that couldn't be matched to a known
 * trigger — deliberately distinct from the named errors above so a caller
 * can tell "the ledger rejected this for a KNOWN reason" apart from
 * "something failed and we don't yet recognize why." Should be rare; if
 * this ever fires in practice it is worth adding a proper mapping.
 */
export class UnrecognizedLedgerDatabaseError extends AppError {
  constructor(message: string, details?: unknown) {
    super({ message, statusCode: 500, code: 'UNRECOGNIZED_LEDGER_DB_ERROR', details });
  }
}

/**
 * ERRCODE → typed error. This is the authoritative mapping (TR-DB-01: map
 * by error code, never by message substring). The codes are set explicitly
 * by each trigger's own `RAISE EXCEPTION ... USING ERRCODE`, so they are
 * stable in a way message text is not.
 */
const ERRCODE_MAPPINGS: Record<string, (m: string) => AppError> = {
  P0001: (m) => new JournalNotBalancedError(m),
  P0002: (m) => new EquityChangeRuleViolationError(m),
  // P0003 is deliberately absent: it is the one code translated into plain
  // language, and `buildNegativeMoneyLocationError` is the single place that
  // decides it. Two entries for one code is how they drift apart.
  P0004: (m) => new InsufficientProfitShareError(m),
  P0005: (m) => new CapitalReturnCapExceededError(m),
  P0006: (m) => new AtomicReversalViolationError(m),
  P0007: (m) => new ImmutableRecordViolationError(m),
  P0008: (m) => new ImmutableAuditEventError(m),
  P0009: (m) => new FiscalPeriodLockedError(m),
};

/**
 * Pulls the PostgreSQL ERRCODE out of whatever Prisma wrapped it in.
 *
 * Prisma surfaces a trigger-raised exception in two structurally different
 * ways depending on the call path. Both were confirmed empirically against
 * PostgreSQL 16 / Prisma 5.22 on 2026-08-17 — this is the verification the
 * previous version of this file flagged as never having been done, and it
 * found that the two paths genuinely differ:
 *
 *   1. Raw path (`$executeRaw*`, and therefore every DEFERRED constraint
 *      trigger, which fires on the `SET CONSTRAINTS ALL IMMEDIATE` issued
 *      by repositories/shared/serializable-write.ts):
 *        PrismaClientKnownRequestError
 *        .code      = 'P2010'          ← Prisma's own "raw query failed"
 *        .meta.code = 'P0001'          ← the trigger's ERRCODE, structured
 *        .meta.message = the trigger's RAISE text
 *
 *   2. ORM path (`.create()` etc., i.e. the non-deferred triggers):
 *        PrismaClientUnknownRequestError
 *        .code = undefined, .meta = undefined
 *        .message contains the serialized ConnectorError, within which the
 *        ERRCODE appears as `code: "P0002"`.
 *
 * Reading `.meta.code` first and falling back to parsing the message covers
 * both. The message parse is not a business-rule match — it extracts the
 * same structured ERRCODE, it just has to dig it out of a string because
 * Prisma did not expose it on that path.
 */
export function extractPostgresErrorCode(error: Error): string | undefined {
  const meta = (error as { meta?: { code?: unknown } }).meta;
  if (meta && typeof meta.code === 'string' && /^P\d{4}$/.test(meta.code)) {
    return meta.code;
  }

  const message = error.message;
  // ORM path — serialized ConnectorError: `PostgresError { code: "P0002", ... }`
  const fromConnectorError = /code: "(P\d{4})"/.exec(message);
  if (fromConnectorError) return fromConnectorError[1];

  // Raw path, when `.meta` is absent — `Raw query failed. Code: \`P0001\`.`
  const fromRawMessage = /Code: `(P\d{4})`/.exec(message);
  if (fromRawMessage) return fromRawMessage[1];

  return undefined;
}

/**
 * Extracts the trigger's own human-readable RAISE text where Prisma exposed
 * it separately, so the typed error carries the trigger's explanation
 * ("money location X would go negative (balance -50.00)") rather than
 * Prisma's wrapper prose. Falls back to the full message.
 */
function extractTriggerMessage(error: Error): string {
  const meta = (error as { meta?: { message?: unknown } }).meta;
  if (meta && typeof meta.message === 'string' && meta.message.length > 0) {
    return meta.message.replace(/^ERROR:\s*/, '');
  }
  const embedded = /message: "((?:[^"\\]|\\.)*)"/.exec(error.message)?.[1];
  if (embedded !== undefined) return embedded.replace(/\\"/g, '"');
  return error.message;
}

/**
 * What the caller knows that the database could not tell us.
 *
 * ── Why a caller has to supply this ─────────────────────────────────────
 *
 * The trigger names the money location by its UUID, and the obvious fix —
 * look the name up — is not available here. By the time this function runs,
 * the transaction that raised the exception has been ABORTED: PostgreSQL
 * answers every subsequent statement on that connection with 25P02
 * (`current transaction is aborted`) until it is rolled back. So there is no
 * query to be made at the only moment the error is still in hand.
 *
 * The name therefore has to come from memory. The caller posting the entry
 * already holds it — it resolved the money location to build the line — so
 * it passes what it knows, and the translation degrades to a generic phrase
 * when it does not.
 */
export interface LedgerErrorContext {
  /** moneyAccountId → the name the founder gave that location. */
  moneyAccountNames?: ReadonlyMap<string, string>;
}

/**
 * `BR-19 violation: money location <uuid> would go negative (balance -50.00)`
 * — the exact `RAISE EXCEPTION` in migration 20260717200419, Trigger 3(a).
 *
 * Parsed here rather than matched as a business rule: TR-DB-01 forbids
 * deciding WHICH rule fired from message text, and that is not what this
 * does. The rule was already established by the ERRCODE; this only lifts two
 * values out of a sentence Postgres gave us no structured form of.
 */
const BR19_TRIGGER_MESSAGE =
  /money location ([0-9a-f-]{36}) would go negative \(balance (-?[\d.]+)\)/i;

/**
 * The one trigger message a shop owner is genuinely likely to meet.
 *
 * Trying to spend more than a money location holds is not a corrupt-ledger
 * event — it is an ordinary mistake, made while standing in a shop, and the
 * raw trigger text answers it with a rule id, a UUID and a negative number.
 * FR-22 asks for the location's name and the shortfall instead.
 *
 * The rule id and the trigger's own words are not discarded; they move to
 * `details`, where the log line and a support conversation still reach them.
 */
function buildNegativeMoneyLocationError(
  triggerMessage: string,
  context: LedgerErrorContext,
): AppError {
  const match = BR19_TRIGGER_MESSAGE.exec(triggerMessage);
  if (!match) {
    // Unparseable: the trigger text changed shape. Say the plain thing that
    // is still true rather than falling back to the raw sentence — being
    // vague is a smaller failure than showing a UUID and a rule id.
    return new NegativeMoneyLocationBalanceError(
      'That would take one of the places you keep money below zero. Record the money coming ' +
        'in first, or pay from somewhere else.',
      { rule: 'BR-19', triggerMessage },
    );
  }

  const [, moneyAccountId, balance] = match as unknown as [string, string, string];
  // The explicit context wins; otherwise fall back to what
  // `resolveMoneyLocation` remembered on the way in. The parameter exists so
  // a test can be deterministic without touching module state.
  const names = context.moneyAccountNames ?? knownMoneyLocationNames();
  const name = names.get(moneyAccountId);
  // The subject reads naturally whether or not we know the name.
  const subject = name ?? 'That place you keep money';
  // Magnitude only, direction in words — never "-৳ 2,300". `Math.abs` via
  // formatTaka, so a trigger that ever reports the shortfall unsigned still
  // reads correctly.
  const shortfall = formatTaka(balance);

  return new NegativeMoneyLocationBalanceError(
    `${subject} does not have enough in it — this would take it ${shortfall} below zero. ` +
      'Record the money coming in first, or pay from somewhere else.',
    { rule: 'BR-19', triggerMessage, moneyAccountId, shortfall },
  );
}

/**
 * Translates a caught database error into a typed ledger error by its
 * PostgreSQL ERRCODE (TR-DB-01). Falls back to
 * UnrecognizedLedgerDatabaseError for anything unmatched, and rethrows
 * anything that isn't an Error at all (a non-Error throw is a bug
 * elsewhere, not a ledger integrity finding).
 *
 * P0003 is translated into plain language (see above). The other eight still
 * surface the trigger's own text: they describe states an ordinary user
 * cannot reach by ordinary use, and one of them — P0009/PL-01 — is asserted
 * on THROUGH this function by test/triggers/trigger-10-fiscal-period-lock,
 * which belongs to the trigger workstream. Translating the rest is a
 * separate, deliberate change and needs that suite's owner.
 */
export function mapDatabaseError(error: unknown, context: LedgerErrorContext = {}): AppError {
  if (!(error instanceof Error)) {
    throw error;
  }

  const errcode = extractPostgresErrorCode(error);
  if (errcode) {
    if (errcode === 'P0003') {
      return buildNegativeMoneyLocationError(extractTriggerMessage(error), context);
    }
    const build = ERRCODE_MAPPINGS[errcode];
    if (build) {
      return build(extractTriggerMessage(error));
    }
  }

  return new UnrecognizedLedgerDatabaseError(
    'A database error occurred while posting to the ledger, and its PostgreSQL error code did ' +
      'not match any known trigger violation. Treat as a potential integrity finding, not a ' +
      'routine failure.',
    { originalMessage: error.message, errcode: errcode ?? null },
  );
}
