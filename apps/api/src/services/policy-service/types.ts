import type { CostingMethod, InventorySystem, Prisma } from '@prisma/client';

/**
 * How a policy value is written down, which decides how it is validated and
 * how a settings screen renders a control for it.
 *
 * `MONEY` is separate from `INTEGER` rather than being "a number with two
 * decimals" because the two are stored differently: a monetary value is a
 * decimal STRING inside the JSON (implementation rule 3), an integer is a
 * native JSON number. Collapsing them would be the first step towards a
 * threshold stored as an IEEE-754 double.
 *
 * `CHOICE` is one of a fixed set of strings, and it carries its options as
 * DATA (`PolicyDefinition.options`) rather than leaving a screen to know
 * them. The two inventory settings are the first of its kind and they are
 * why it exists: which stock system a business runs and which costing
 * method it uses are choices with consequences a founder cannot see from
 * the words alone.
 */
export type PolicyKind = 'MONEY' | 'INTEGER' | 'BOOLEAN' | 'WEIGHTS' | 'CHOICE';

export type PolicyValue = string | number | boolean | Record<string, number>;

/**
 * One setting, declared.
 *
 * Every field here is required except `notInEffectBecause`, and that is the
 * design: a policy cannot be added without saying what it does, what
 * changes when it changes, and whether anything reads it. The register in
 * `policy-registry.ts` explains at length why.
 */
export interface PolicyDefinition {
  key: string;
  kind: PolicyKind;
  /** What the setting is called on the settings screen. */
  label: string;
  /** Why a founder would change it, in their own language. */
  help: string;
  /**
   * What actually changes in the product when this value changes.
   *
   * Distinct from `help` on purpose. `help` explains the concept; this
   * names the observable consequence, which is the only thing that makes a
   * settings screen trustworthy — a founder who changes a number and
   * cannot tell whether anything happened will not change another one.
   */
  effect: string;
  /** Used whenever no row exists. A missing row must never mean "no
   * setting" — see the register's own note on why. */
  defaultValue: PolicyValue;
  /** Throws `ValidationError` with a message written for the founder, or
   * returns the value normalised for storage. */
  validate: (value: unknown) => PolicyValue;
  /**
   * True when something outside this module reads this value.
   *
   * `policy-registry.test.ts` proves the claim by scanning the source for a
   * reader, so this cannot be set optimistically. A setting a founder can
   * edit that changes nothing is worse than no setting at all.
   */
  inEffect: boolean;
  /**
   * How a consumer gets at this value — the name of the typed reader on
   * `PolicyService`, or the key itself where a consumer reads it directly.
   *
   * Required whenever `inEffect` is true, and it is what makes the claim
   * checkable: the test scans the source for a caller of this symbol. It
   * doubles as the answer to "who uses this?", which is the question a
   * settings screen makes somebody ask eventually.
   */
  readVia?: string;
  /** Required whenever `inEffect` is false, and enforced by test. An
   * omission with no reason is indistinguishable from an oversight. */
  notInEffectBecause?: string;
  /**
   * CHOICE only, and required for it: every legal value, each with the
   * sentence a founder needs in order to pick between them.
   *
   * Carried as data rather than left to the settings screen because these
   * are choices with CONSEQUENCES — which stock system a business runs
   * decides what entries a purchase produces, and which costing method it
   * uses decides both its reported profit and its reported assets
   * (AC-147). A screen offering them as bare enum spellings would be asking
   * a shopkeeper to choose between two words, which is exactly what FR-91
   * and FR-92 say must not happen.
   */
  options?: readonly PolicyOption[];
}

export interface PolicyOption {
  value: string;
  label: string;
  /** What choosing this costs and buys, in the founder's own language. */
  help: string;
  /** A caution that does NOT stop the choice. LIFO's standing under the
   * accounting rules Bangladesh follows (IE-12) is the only one today, and
   * it is a caution rather than a refusal because the PRD is explicit that
   * the method ships so its effect can be seen. */
  caution?: string;
}

/** One setting with its current value, as a screen needs it. */
export interface PolicySetting {
  key: string;
  kind: PolicyKind;
  label: string;
  help: string;
  effect: string;
  value: PolicyValue;
  defaultValue: PolicyValue;
  /** Present only for a CHOICE — the legal values with their explanations,
   * so a screen renders a real chooser rather than a text box. */
  options?: readonly PolicyOption[];
  /** True when the stored value differs from the shipped default, so a
   * screen can say which figures this business has actually chosen. */
  customised: boolean;
  /** When it was last saved, or `null` when no row exists and the default
   * is in use. Null is a real answer — "never set" and "set to the default"
   * are different facts. */
  updatedAt: Date | null;
}

/**
 * The capitalise-or-expense recommendation (FR-111, FR-04).
 *
 * A recommendation with a reason, never a rule: FR-111 is explicit that
 * this is presented as guidance and never enforced. The reason is composed
 * here rather than on the client so that the threshold, the comparison and
 * the sentence explaining it can never disagree (principle A6).
 */
export interface CapitalisationGuidance {
  /** The amount the guidance was asked about, normalised to 2dp. */
  amount: string;
  /** The threshold it was compared against, as it stands right now. */
  threshold: string;
  recommendation: 'EQUIPMENT_REGISTER' | 'RUNNING_COST';
  /** One sentence naming what to do and why. Safe on a Simple-mode
   * surface. */
  reason: string;
}

/**
 * Reads and writes the founder-configurable parameters (FR-03, FR-04).
 *
 * Owns what a legal value is, what a missing row means, and — through the
 * register — which settings are real. The repository owns only storage.
 */
export interface PolicyService {
  /** Every setting that changes something, with its current value. */
  listSettings(): Promise<PolicySetting[]>;
  /** The current value for one key, falling back to the registered
   * default. Throws `NotFoundError` for a key that is not registered — an
   * unknown key is a bug in the caller, never an empty setting. */
  getValue(key: string): Promise<PolicyValue>;
  /**
   * Validates and stores a value.
   *
   * Refuses a key that is not registered, and refuses a key that is
   * registered but reads by nothing: offering to save a figure the product
   * ignores is the defect this whole module exists to remove.
   */
  setValue(key: string, value: unknown): Promise<PolicySetting>;

  // ── Typed readers, for the consumers ──────────────────────────────────
  //
  // Each one exists so a consumer never has to know the key spelling, the
  // JSON shape or what to do when a row is missing. A consumer that reads
  // `findByKey` directly and type-checks the result inline is how the
  // fallback drifts away from the default the settings screen shows.

  /** FR-04 — bank matching tolerance, in whole days. */
  getReconciliationDateToleranceDays(): Promise<number>;
  /** FR-04 — the amount at or above which a purchase is suggested for the
   * equipment register, as a fixed-2dp string. */
  getAssetCapitalizationThreshold(): Promise<string>;
  /** FR-111 — the recommendation for one purchase amount, with its
   * reason. */
  getCapitalisationGuidance(amount: string | Prisma.Decimal): Promise<CapitalisationGuidance>;

  /** FR-91 — perpetual or periodic, for this business. */
  getInventorySystem(): Promise<InventorySystem>;
  /** FR-92 — the business-wide default a product may override. */
  getDefaultCostingMethod(): Promise<CostingMethod>;
}
