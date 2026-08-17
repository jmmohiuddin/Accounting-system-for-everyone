import { Prisma, type CostingMethod, type InventorySystem } from '@prisma/client';
import { NotFoundError, ValidationError } from '../../errors/AppError.js';
import { policyRepository } from '../../repositories/policy-repository/policy.repository.js';
import type { PolicyRepository } from '../../repositories/policy-repository/types.js';
import { POLICY_KEYS, policyDefinition, effectivePolicies } from './policy-registry.js';
import type {
  CapitalisationGuidance,
  PolicyDefinition,
  PolicyService,
  PolicySetting,
  PolicyValue,
} from './types.js';

/**
 * The founder-configurable parameters (FR-03, FR-04).
 *
 * ── What this service is actually for ───────────────────────────────────
 *
 * Not "wrapping the Policy table". The table had a reader already. What was
 * missing was a place that knows **what a key means**: its type, its legal
 * range, what a missing row falls back to, and whether the product reads it
 * at all. Without that, `PolicyRepository.findByKey` returns
 * `Prisma.JsonValue` and every consumer type-checks it inline with its own
 * private fallback — which is how the value a settings screen displays and
 * the value an engine uses drift apart while both look correct.
 *
 * ── A stored value is validated on the way IN, never on the way out ─────
 *
 * `setValue` runs the registered validator and stores the normalised
 * result, so a row in this table is always well-formed. The readers below
 * still guard against a malformed row, because `seed.ts` writes directly
 * and a database can be edited by hand — but that guard falls back to the
 * documented default rather than throwing. A bad row must degrade one
 * setting, never take down the screen that would let a founder fix it.
 */
export class PolicyServiceImpl implements PolicyService {
  constructor(private readonly policies: PolicyRepository = policyRepository) {}

  async listSettings(): Promise<PolicySetting[]> {
    // One read for the whole screen rather than one per key: eight round
    // trips to render eight fields is a cost with nothing to show for it.
    const rows = await this.policies.findAll();
    const byKey = new Map(rows.map((row) => [row.key, row]));

    // Only the settings that change something. A screen offering the rest
    // would be promising behaviour the product does not have — the exact
    // defect this module was written to remove. The dormant ones are named
    // in `policy-registry.ts`, not hidden.
    return effectivePolicies().map((definition) => {
      const row = byKey.get(definition.key);
      const value = this.readValue(definition, row?.value);
      return {
        key: definition.key,
        kind: definition.kind,
        label: definition.label,
        help: definition.help,
        effect: definition.effect,
        value,
        defaultValue: definition.defaultValue,
        options: definition.options,
        customised: !valuesEqual(value, definition.defaultValue),
        // Null when no row exists. "Never set" and "set back to the
        // default" are different facts and the screen says which.
        updatedAt: row?.updatedAt ?? null,
      };
    });
  }

  async getValue(key: string): Promise<PolicyValue> {
    const definition = requireDefinition(key);
    const row = await this.policies.findByKey(key);
    return this.readValue(definition, row?.value);
  }

  async setValue(key: string, value: unknown): Promise<PolicySetting> {
    const definition = requireDefinition(key);

    // Refusing to save a setting nothing reads is not pedantry. A founder
    // who sets a reserve floor and is told it was saved has been told the
    // business will hold money back, and nothing will. Failing loudly here
    // is the only honest answer until a consumer exists.
    if (!definition.inEffect) {
      throw new ValidationError(
        `“${definition.label}” cannot be set yet: ${definition.notInEffectBecause ?? 'nothing reads it.'}`,
      );
    }

    const normalised = definition.validate(value);
    const row = await this.policies.upsert(key, normalised as Prisma.InputJsonValue);

    return {
      key: definition.key,
      kind: definition.kind,
      label: definition.label,
      help: definition.help,
      effect: definition.effect,
      value: normalised,
      defaultValue: definition.defaultValue,
      options: definition.options,
      customised: !valuesEqual(normalised, definition.defaultValue),
      updatedAt: row.updatedAt,
    };
  }

  // ── Typed readers ─────────────────────────────────────────────────────

  async getReconciliationDateToleranceDays(): Promise<number> {
    const value = await this.getValue(POLICY_KEYS.RECONCILIATION_DATE_TOLERANCE_DAYS);
    return value as number;
  }

  async getAssetCapitalizationThreshold(): Promise<string> {
    const value = await this.getValue(POLICY_KEYS.ASSET_CAPITALIZATION_THRESHOLD);
    return value as string;
  }

  /** FR-91. The cast is safe because `validate` is the only way a value
   * reaches storage and it rejects anything outside the enum — the same
   * reasoning every reader above rests on. */
  async getInventorySystem(): Promise<InventorySystem> {
    const value = await this.getValue(POLICY_KEYS.INVENTORY_SYSTEM);
    return value as InventorySystem;
  }

  /** FR-92. The BUSINESS default; a product may carry its own, and the
   * product's own always wins (`Product.costingMethod`). */
  async getDefaultCostingMethod(): Promise<CostingMethod> {
    const value = await this.getValue(POLICY_KEYS.DEFAULT_COSTING_METHOD);
    return value as CostingMethod;
  }

  /**
   * FR-111 — capitalise-or-expense guidance at purchase.
   *
   * A recommendation with its reason, and never a rule. FR-111 is explicit:
   * "presented as a recommendation with the reason — never as a hard rule".
   * So this returns words and a verdict; it refuses nothing, blocks
   * nothing, and no caller is expected to obey it.
   *
   * The comparison is `>=`, not `>`. A threshold reads to everyone as "this
   * much or more", and a purchase for exactly the figure the founder typed
   * falling on the wrong side of their own line is the kind of off-by-one
   * that destroys trust in a suggestion.
   *
   * The sentence is composed here rather than on the client so the
   * threshold, the comparison and the explanation can never disagree
   * (principle A6), and so it stays sayable on a Simple-mode screen.
   */
  async getCapitalisationGuidance(
    amount: string | Prisma.Decimal,
  ): Promise<CapitalisationGuidance> {
    let value: Prisma.Decimal;
    try {
      value = new Prisma.Decimal(amount);
    } catch {
      throw new ValidationError('That is not a valid amount');
    }
    if (value.isNegative()) {
      throw new ValidationError('An amount cannot be less than zero');
    }

    const threshold = await this.getAssetCapitalizationThreshold();
    const capitalise = value.greaterThanOrEqualTo(new Prisma.Decimal(threshold));

    return {
      amount: value.toFixed(2),
      threshold,
      recommendation: capitalise ? 'EQUIPMENT_REGISTER' : 'RUNNING_COST',
      reason: capitalise
        ? 'This is at or above the size you set for equipment, so it is probably something you will use for years. Recording it in the equipment register spreads its cost across those years instead of putting the whole amount against this one month.'
        : 'This is below the size you set for equipment, so treating it as a running cost of this month is the simpler and usually the right answer. Record it in the equipment register anyway if you expect to still be using it in a few years.',
    };
  }

  /**
   * A stored value, or the default when there is no row — or when the row
   * is malformed.
   *
   * The malformed case matters more than it looks. `seed.ts` writes these
   * rows directly and a support engineer can edit one by hand, so a value
   * that fails its own validator is genuinely reachable. Throwing here
   * would take out the settings screen, which is the one place the founder
   * could put it right; falling back to the documented default keeps every
   * other setting readable and leaves the bad one showing its default.
   */
  private readValue(definition: PolicyDefinition, stored: unknown): PolicyValue {
    if (stored === undefined || stored === null) return definition.defaultValue;
    try {
      return definition.validate(stored);
    } catch {
      return definition.defaultValue;
    }
  }
}

function requireDefinition(key: string): PolicyDefinition {
  const definition = policyDefinition(key);
  if (!definition) {
    // Not a 404 in the "you asked for a row that does not exist" sense —
    // this key is not a setting this product has, and inventing storage for
    // it would recreate the untyped bag the register replaced.
    throw new NotFoundError(`There is no setting called ${key}`);
  }
  return definition;
}

/** Value equality across every `PolicyKind`, including the weights object.
 * Written out rather than reached for via JSON.stringify, which compares
 * key ORDER and would report an unchanged setting as customised. */
function valuesEqual(a: PolicyValue, b: PolicyValue): boolean {
  if (typeof a !== 'object' || typeof b !== 'object') return a === b;
  const aKeys = Object.keys(a).sort();
  const bKeys = Object.keys(b).sort();
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((key, index) => key === bKeys[index] && a[key] === b[key]);
}

export const policyService = new PolicyServiceImpl();
