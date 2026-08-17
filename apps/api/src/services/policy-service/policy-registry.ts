import { Prisma } from '@prisma/client';
import { ValidationError } from '../../errors/AppError.js';
import type { PolicyDefinition, PolicyKind } from './types.js';

/**
 * ══════════════════════════════════════════════════════════════════════
 *  The register of every setting this product has
 * ══════════════════════════════════════════════════════════════════════
 *
 * FR-03, FR-04. `seed.ts` wrote eight policy rows; six of them were read by
 * nothing at all, one appeared only inside a code comment complaining about
 * this, and exactly one had a real consumer. A key/value table with no
 * register of what the keys mean is how that happens: a row can be added by
 * a seed, look configured on a screen, and change nothing anywhere.
 *
 * So a policy is not a row here. It is a **declaration** — a type, a
 * default, a sentence saying what changes when it changes, and an honest
 * statement of whether anything reads it yet.
 *
 * ── `inEffect` is the whole point ───────────────────────────────────────
 *
 * A setting the founder can edit that changes nothing is worse than no
 * setting at all: it is a promise the software does not keep, and the
 * founder has no way to discover that. So every definition says whether a
 * consumer exists, `policy-registry.test.ts` proves that claim by scanning
 * the source for a reader, and the settings screen offers only the ones
 * that are true. A key declared `inEffect: true` with no reader fails the
 * build; a key declared `inEffect: false` is documented, not offered, and
 * listed as outstanding work.
 *
 * ── Why defaults live here and not only in `seed.ts` ────────────────────
 *
 * A missing row must never mean "no setting". Reading falls back to the
 * default below, so a database seeded before a key existed behaves exactly
 * like one seeded after it, and a founder who has never opened the settings
 * screen gets the same behaviour as one who opened it and saved without
 * changing anything. `seed.ts` still writes the rows; it is now the second
 * copy of these values rather than the only one, and
 * `policy-registry.test.ts` asserts the two agree.
 *
 * ── Money is a string, always ───────────────────────────────────────────
 *
 * Implementation rule 3: a monetary value is stored as a decimal-string
 * literal inside the JSON, never as a native JSON number, because a JSON
 * number is an IEEE-754 double. A threshold of 50000.00 survives that
 * intact; the rule exists so that nobody has to check which amounts do.
 */

export const POLICY_KEYS = {
  RESERVE_ENABLED: 'reserve_enabled',
  RESERVE_FLOOR_AMOUNT: 'reserve_floor_amount',
  EXPENSE_RECEIPT_THRESHOLD: 'expense_receipt_threshold',
  ASSET_CAPITALIZATION_THRESHOLD: 'asset_capitalization_threshold',
  RECONCILIATION_DATE_TOLERANCE_DAYS: 'reconciliation_date_tolerance_days',
  FINANCIAL_HEALTH_WEIGHTS: 'financial_health_weights',
  FOUNDER_LOAN_INTEREST_ENABLED: 'founder_loan_interest_enabled',
  SUBSCRIPTION_REMINDER_WINDOW_DAYS: 'subscription_reminder_window_days',
  INVENTORY_SYSTEM: 'inventory_system',
  DEFAULT_COSTING_METHOD: 'default_costing_method',
} as const;

export type PolicyKey = (typeof POLICY_KEYS)[keyof typeof POLICY_KEYS];

// ── Validators ─────────────────────────────────────────────────────────
//
// Each one throws a `ValidationError` whose message says what was expected
// in the founder's own terms, because these messages reach a settings form
// directly. "Expected number, received string" is a message for whoever
// wrote the code, not for whoever is trying to set a threshold.

function money(label: string) {
  return (value: unknown): string => {
    if (typeof value !== 'string') {
      throw new ValidationError(
        `${label} must be an amount, written as digits — for example 50000.00`,
      );
    }
    let decimal: Prisma.Decimal;
    try {
      decimal = new Prisma.Decimal(value);
    } catch {
      throw new ValidationError(`${label} is not a valid amount`);
    }
    if (decimal.isNegative()) {
      throw new ValidationError(`${label} cannot be less than zero`);
    }
    // Normalised on the way in, so two founders typing "50000" and
    // "50000.00" cannot produce two rows that render differently for the
    // same setting.
    return decimal.toFixed(2);
  };
}

function wholeDays(label: string, min: number, max: number) {
  return (value: unknown): number => {
    if (typeof value !== 'number' || !Number.isInteger(value)) {
      throw new ValidationError(`${label} must be a whole number of days`);
    }
    if (value < min || value > max) {
      throw new ValidationError(`${label} must be between ${min} and ${max} days`);
    }
    return value;
  };
}

function oneOf(label: string, allowed: readonly string[]) {
  return (value: unknown): string => {
    if (typeof value !== 'string' || !allowed.includes(value)) {
      // The allowed values are enum spellings, which a founder never types
      // — this message is for the case where a request body carries
      // something else, and it names the choices so the fix is obvious
      // without a schema in hand.
      throw new ValidationError(`${label} must be one of: ${allowed.join(', ')}`);
    }
    return value;
  };
}

function yesOrNo(label: string) {
  return (value: unknown): boolean => {
    if (typeof value !== 'boolean') {
      throw new ValidationError(`${label} must be either on or off`);
    }
    return value;
  };
}

/**
 * Relative weights that must total 100.
 *
 * Validated even though nothing reads it yet, and that is deliberate: the
 * moment a consumer appears it will find well-formed data, rather than
 * whatever shape a seed happened to write in the meantime.
 */
function healthWeights(value: unknown): Record<string, number> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ValidationError('Health weights must be a set of named percentages');
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) {
    throw new ValidationError('Health weights must name at least one factor');
  }
  const result: Record<string, number> = {};
  let total = 0;
  for (const [name, weight] of entries) {
    if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0) {
      throw new ValidationError(`The weight for ${name} must be a number of zero or more`);
    }
    result[name] = weight;
    total += weight;
  }
  if (total !== 100) {
    throw new ValidationError(`Health weights must add up to 100. These add up to ${total}.`);
  }
  return result;
}

/**
 * Every policy, in the order a settings screen reads best: what the founder
 * is most likely to want to change first.
 */
export const POLICY_DEFINITIONS: readonly PolicyDefinition[] = [
  {
    key: POLICY_KEYS.ASSET_CAPITALIZATION_THRESHOLD,
    kind: 'MONEY',
    label: 'Treat a purchase this size or larger as equipment',
    help: 'Something you buy to use for years belongs in the equipment register, where its cost is spread across the years it serves, rather than landing entirely on the month you bought it. Below this figure the effort of tracking an item costs more than the accuracy it buys.',
    effect: 'Changes the suggestion you get when you record a purchase at or above this amount.',
    defaultValue: '50000.00',
    validate: money('The equipment threshold'),
    inEffect: true,
    readVia: 'getCapitalisationGuidance',
  },
  {
    key: POLICY_KEYS.RECONCILIATION_DATE_TOLERANCE_DAYS,
    kind: 'INTEGER',
    label: 'How many days apart a bank line and your record may be',
    help: 'A payment you recorded on Sunday can reach the bank on Tuesday. Within this many days the two are treated as the same event; beyond it they are flagged as a date that does not agree.',
    effect: 'Changes which bank statement lines match your records automatically.',
    defaultValue: 3,
    // Zero is legal and means "same day only" — a real choice for a
    // business whose money moves instantly. Thirty is the ceiling because
    // beyond a month, "these are the same payment" stops being a tolerance
    // and becomes a guess.
    validate: wholeDays('The matching tolerance', 0, 30),
    inEffect: true,
    readVia: 'getReconciliationDateToleranceDays',
  },
  {
    key: POLICY_KEYS.SUBSCRIPTION_REMINDER_WINDOW_DAYS,
    kind: 'INTEGER',
    label: 'How many days before a renewal to warn you',
    help: 'A subscription renewing inside this window is highlighted on your home screen.',
    effect: 'Changes which renewals appear as due soon.',
    defaultValue: 14,
    validate: wholeDays('The reminder window', 1, 90),
    inEffect: true,
    // Read directly by SubscriptionService, which predates this register
    // and owns its own fallback. The key literal is what the scan finds.
    readVia: 'subscription_reminder_window_days',
  },
  // ── The two inventory settings (FR-91, FR-92) ────────────────────────
  //
  // These live here rather than on a business row because there is no
  // business row: D-01 defers multi-tenancy, and this table is where
  // per-business configuration lives in the meantime. When a `Business`
  // model arrives, `inventorySystem` and `defaultCostingMethod` are columns
  // on it (TRD §4.1 already names them) and these two keys become a
  // migration, not a rewrite — the readers below are the only callers, so
  // moving them is one file.
  {
    key: POLICY_KEYS.INVENTORY_SYSTEM,
    kind: 'CHOICE',
    label: 'How you keep track of stock',
    help: 'Two ways of knowing what you hold. One updates every time something moves; the other only knows when you count the shelves.',
    effect:
      'Changes what happens when you record buying and selling stock, and whether the cost of a sale is worked out at the time or at the end of the period.',
    defaultValue: 'PERPETUAL',
    validate: oneOf('The stock-tracking setting', ['PERPETUAL', 'PERIODIC']),
    options: [
      {
        value: 'PERPETUAL',
        label: 'Keep a running count',
        help: 'You always know what you hold and what each sale cost you, because every purchase and every sale updates it. It takes more effort to keep up, and it is the only way to measure stock that goes missing.',
      },
      {
        value: 'PERIODIC',
        label: 'Count the shelves now and then',
        help: 'Less to keep up with day to day. Between counts you do not know what you hold, and anything lost or stolen is silently treated as sold.',
      },
    ],
    inEffect: true,
    readVia: 'getInventorySystem',
  },
  {
    key: POLICY_KEYS.DEFAULT_COSTING_METHOD,
    kind: 'CHOICE',
    label: 'Which stock you count as sold first, for new items',
    help: 'When you have bought the same item at different prices, this decides which of those prices your sales are charged at. It is a choice, not a fact, and it changes both your profit and what your remaining stock is worth.',
    // ── This `effect` sentence is narrow on purpose ─────────────────────
    //
    // Each product is given a way of costing WHEN IT IS CREATED, and keeps
    // it. Nothing already on the shelf reads this setting, so changing it
    // cannot restate a recorded sale or a closed period — it changes what
    // the next new item starts with. Saying anything broader here would be
    // promising a retroactive effect the engine deliberately does not have,
    // and `effect` is the field a founder trusts to tell them what moves.
    effect:
      'Changes which way of costing a new product starts with. Items you have already set up keep the way they were given, so nothing already recorded changes.',
    defaultValue: 'FIFO',
    validate: oneOf('The costing setting', ['FIFO', 'LIFO', 'WEIGHTED_AVERAGE', 'SPECIFIC']),
    options: [
      {
        value: 'FIFO',
        label: 'Oldest stock goes first',
        help: 'What you bought earliest is treated as sold earliest. The stock left over is valued at your most recent prices, which is usually closest to what it would cost to replace.',
      },
      {
        value: 'LIFO',
        label: 'Newest stock goes first',
        help: 'What you bought most recently is treated as sold first. When prices are rising this makes your sales look more expensive and your profit smaller.',
        caution:
          'Most of the world, including Bangladesh, does not accept this method for published accounts. It is offered so you can see what it would do to your figures. If an outside accountant or a bank will read these books, choose one of the others.',
      },
      {
        value: 'WEIGHTED_AVERAGE',
        label: 'Average what you paid',
        help: 'Every unit costs the average of everything you have paid, recalculated each time you buy more. Simplest to explain and the least affected by which order things happened in.',
      },
      {
        value: 'SPECIFIC',
        label: 'Each item at its own cost',
        help: 'Every unit is tracked individually and costs exactly what that unit cost. Only possible for items you can tell apart one by one, such as anything with a serial number.',
      },
    ],
    inEffect: true,
    readVia: 'getDefaultCostingMethod',
  },
  {
    key: POLICY_KEYS.EXPENSE_RECEIPT_THRESHOLD,
    kind: 'MONEY',
    label: 'Require proof for a spend this size or larger',
    help: 'The amount above which a purchase is expected to carry a receipt or a bill.',
    effect: 'Nothing yet — see below.',
    defaultValue: '5000.00',
    validate: money('The receipt threshold'),
    inEffect: false,
    notInEffectBecause:
      'No recording path asks for proof against this figure. Proof upload is optional everywhere it exists, so the threshold would be a rule nothing enforces.',
  },
  {
    key: POLICY_KEYS.RESERVE_ENABLED,
    kind: 'BOOLEAN',
    label: 'Keep a reserve floor',
    help: 'Whether the business holds back a minimum balance before money can be taken out.',
    effect: 'Nothing yet — see below.',
    defaultValue: false,
    validate: yesOrNo('The reserve setting'),
    inEffect: false,
    notInEffectBecause:
      'The withdrawal floor lived in the fifty-fifty profit allocation sweep, which was removed. Nothing checks a reserve today, and the period close that replaced the sweep does not.',
  },
  {
    key: POLICY_KEYS.RESERVE_FLOOR_AMOUNT,
    kind: 'MONEY',
    label: 'The reserve floor',
    help: 'The minimum balance to hold back, when a reserve floor is kept.',
    effect: 'Nothing yet — see below.',
    defaultValue: '0.00',
    validate: money('The reserve floor'),
    inEffect: false,
    notInEffectBecause:
      'Same as the reserve setting above — the code that enforced it was removed.',
  },
  {
    key: POLICY_KEYS.FOUNDER_LOAN_INTEREST_ENABLED,
    kind: 'BOOLEAN',
    label: 'Charge interest on money an owner lends the business',
    help: 'Whether a loan from an owner accrues interest over its life.',
    effect: 'Nothing yet — see below.',
    defaultValue: false,
    validate: yesOrNo('The owner loan interest setting'),
    inEffect: false,
    notInEffectBecause:
      'The loan register computes interest from each loan’s own agreed rate, which is the more specific fact and the one a lender would recognise. This flag would have to override that, and no rule says which wins.',
  },
  {
    key: POLICY_KEYS.FINANCIAL_HEALTH_WEIGHTS,
    kind: 'WEIGHTS',
    label: 'How the health score is weighted',
    help: 'The relative importance of each factor in an overall health score.',
    effect: 'Nothing yet — see below.',
    defaultValue: {
      cashRunway: 30,
      profitTrend: 25,
      expenseControl: 20,
      reserveAdequacy: 15,
      reconciliationCurrency: 10,
    },
    validate: healthWeights,
    inEffect: false,
    notInEffectBecause:
      'There is no health score. Two of the five factors it weights — reserve adequacy and the ratio system — do not exist either, so a score built on it today would be weighting things nobody measures.',
  },
];

const BY_KEY = new Map(POLICY_DEFINITIONS.map((definition) => [definition.key, definition]));

export function policyDefinition(key: string): PolicyDefinition | undefined {
  return BY_KEY.get(key);
}

/** The ones a founder is offered — every one of which changes something. */
export function effectivePolicies(): PolicyDefinition[] {
  return POLICY_DEFINITIONS.filter((definition) => definition.inEffect);
}

/** Declared, defaulted, validated, and read by nothing yet. Named rather
 * than hidden: an undocumented gap becomes an assumed feature. */
export function dormantPolicies(): PolicyDefinition[] {
  return POLICY_DEFINITIONS.filter((definition) => !definition.inEffect);
}

export type { PolicyKind };
