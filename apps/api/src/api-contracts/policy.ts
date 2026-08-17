import type { CapitalisationGuidanceDto, PolicySettingDto, PolicyValueDto } from '@nfos/shared';
import type { CapitalisationGuidance, PolicySetting } from '../services/policy-service/types.js';
import { toIsoString } from './common.js';

export type { CapitalisationGuidanceDto, PolicySettingDto, PolicyValueDto };

/**
 * A policy value crosses the boundary in the shape it is stored in — a
 * monetary value as its fixed-2dp string, an integer as a number, a boolean
 * as a boolean (Architecture §31). There is deliberately no conversion
 * here: the Policy Service already normalised the value when it validated
 * it, and a second normalisation on the way out is a second place for the
 * two to disagree.
 */
export function toPolicySettingDto(setting: PolicySetting): PolicySettingDto {
  return {
    key: setting.key,
    kind: setting.kind,
    label: setting.label,
    help: setting.help,
    effect: setting.effect,
    value: setting.value,
    defaultValue: setting.defaultValue,
    customised: setting.customised,
    updatedAt: setting.updatedAt ? toIsoString(setting.updatedAt) : null,
  };
}

export function toCapitalisationGuidanceDto(
  guidance: CapitalisationGuidance,
): CapitalisationGuidanceDto {
  return {
    amount: guidance.amount,
    threshold: guidance.threshold,
    recommendation: guidance.recommendation,
    reason: guidance.reason,
  };
}
