import type { IsoDateString, MoneyString } from '../common.js';

/**
 * Business settings — the founder-configurable parameters (FR-03, FR-04).
 *
 * ── Why the wire shape carries prose ────────────────────────────────────
 *
 * `label`, `help` and `effect` come from the server rather than being
 * hard-coded into a settings screen. A setting's name and the sentence
 * describing what it changes belong beside the code that decides what it
 * changes; kept on the client they drift the first time a consumer's
 * behaviour is adjusted, and a settings screen that describes last
 * release's behaviour is worse than one that describes none.
 */

export type PolicyKindDto = 'MONEY' | 'INTEGER' | 'BOOLEAN' | 'WEIGHTS' | 'CHOICE';

/**
 * One legal value of a CHOICE setting, with the words a founder needs in
 * order to pick between them.
 *
 * Server-side for the same reason `label`/`help`/`effect` are: the two
 * inventory settings (FR-91, FR-92) are choices whose CONSEQUENCES are the
 * whole point — which stock system a business runs decides what entries a
 * purchase produces, and which costing method it uses decides both its
 * reported profit and its reported assets. A screen spelling those
 * trade-offs itself would be describing engine behaviour from a distance,
 * and would keep describing it after the engine changed.
 */
export interface PolicyOptionDto {
  value: string;
  label: string;
  help: string;
  /** A caution that does NOT stop the choice — offered so the founder
   * chooses knowing, never to refuse the choice for them. */
  caution?: string;
}

/**
 * A monetary policy arrives as a fixed-2dp string, an integer as a number,
 * a boolean as a boolean (Architecture §31 — money never crosses this
 * boundary as a JSON number).
 */
export type PolicyValueDto = string | number | boolean | Record<string, number>;

export interface PolicySettingDto {
  key: string;
  kind: PolicyKindDto;
  /** What it is called. */
  label: string;
  /** Why a founder would change it. */
  help: string;
  /** What observably changes when they do. Never a restatement of `help`. */
  effect: string;
  value: PolicyValueDto;
  defaultValue: PolicyValueDto;
  /** Present only when `kind` is CHOICE, and always present then. */
  options?: PolicyOptionDto[];
  /** True when the stored value differs from the shipped default. */
  customised: boolean;
  /** `null` when no value has ever been saved and the default is in use —
   * a different fact from "saved, and happens to equal the default". */
  updatedAt: IsoDateString | null;
}

export interface PolicySettingsResponseDto {
  settings: PolicySettingDto[];
}

export interface UpdatePolicyInputDto {
  value: PolicyValueDto;
}

/**
 * Capitalise-or-expense guidance (FR-111).
 *
 * A recommendation with its reason, never a rule — FR-111 is explicit that
 * this is presented as guidance and never enforced. Composed server-side so
 * the threshold, the comparison and the sentence explaining it can never
 * disagree (principle A6).
 */
export interface CapitalisationGuidanceDto {
  amount: MoneyString;
  threshold: MoneyString;
  recommendation: 'EQUIPMENT_REGISTER' | 'RUNNING_COST';
  reason: string;
}
