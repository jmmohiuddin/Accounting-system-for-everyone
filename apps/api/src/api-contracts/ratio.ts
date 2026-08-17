import type {
  LeverageTradeOffDto,
  RatioAverageEndpointsDto,
  RatioDto,
  RatioInputFigureDto,
  RatioReportDto,
  RatioTrendPointDto,
  RatioTrendReportDto,
  RatioTrendValueDto,
} from '@nfos/shared';
import type {
  LeverageTradeOff,
  Ratio,
  RatioAverageEndpoints,
  RatioInputFigure,
  RatioReport,
  RatioTrendPoint,
  RatioTrendReport,
  RatioTrendValue,
} from '../services/ratio-service/types.js';
import { RATIO_COPY } from '../services/ratio-service/ratio-copy.js';
import { decimalsFor, displayOf } from '../services/ratio-service/ratio-math.js';
import { toIsoString, toMoneyString } from './common.js';
import { toStatementDisplay } from './report.js';

export type {
  LeverageTradeOffDto,
  RatioDto,
  RatioInputFigureDto,
  RatioReportDto,
  RatioTrendReportDto,
};

/**
 * Ratios on the wire (M17).
 *
 * The one thing this mapper must not do is turn an unavailable ratio into a
 * renderable one. `value` and `display` are null together, `unavailable` is
 * non-null exactly then, and `presented` comes straight from the service —
 * it is not recomputed here, because a second gate that could disagree with
 * the first is worse than one gate.
 *
 * Input figures use the same money presentation as every financial
 * statement (RS-11: negatives in parentheses), so a figure a reader has
 * just seen on the Balance Sheet looks identical when it reappears here as
 * a ratio's input.
 */

function toEndpointsDto(endpoints: RatioAverageEndpoints): RatioAverageEndpointsDto {
  return {
    openingLabel: endpoints.openingLabel,
    opening: toMoneyString(endpoints.opening),
    openingDisplay: toStatementDisplay(endpoints.opening),
    closingLabel: endpoints.closingLabel,
    closing: toMoneyString(endpoints.closing),
    closingDisplay: toStatementDisplay(endpoints.closing),
  };
}

function toRatioInputFigureDto(input: RatioInputFigure): RatioInputFigureDto {
  return {
    label: input.label,
    value: toMoneyString(input.amount),
    display: toStatementDisplay(input.amount),
    source: input.source,
    moment: input.moment,
    statementLine: input.statementLine,
    endpoints: input.endpoints === null ? null : toEndpointsDto(input.endpoints),
  };
}

export function toRatioDto(ratio: Ratio): RatioDto {
  return {
    key: ratio.key,
    name: ratio.name,
    plainName: ratio.plainName,
    category: ratio.category,
    unit: ratio.unit,
    formula: ratio.formula,
    inputs: ratio.inputs.map(toRatioInputFigureDto),
    // A ratio value is not money: it is a count of times, a share, a
    // percentage or a number of days, and forcing it through the 2-decimal
    // money format would print "45.20" for a figure rounded to one place.
    // Fixed to the unit's own places so the machine-readable string and the
    // display string can never round differently.
    value: ratio.value === null ? null : ratio.value.toFixed(decimalsFor(ratio.unit)),
    display: ratio.value === null ? null : displayOf(ratio.value, ratio.unit),
    reading: ratio.reading,
    limitation: ratio.limitation,
    unavailable: ratio.unavailable,
    presented: ratio.presented,
  };
}

function toLeverageDto(leverage: LeverageTradeOff): LeverageTradeOffDto {
  return {
    heading: leverage.heading,
    upside: leverage.upside,
    downside: leverage.downside,
    worked: leverage.worked,
  };
}

export function toRatioReportDto(report: RatioReport): RatioReportDto {
  return {
    periodStart: toIsoString(report.periodStart),
    periodEnd: toIsoString(report.periodEnd),
    asOf: toIsoString(report.asOf),
    openingAsOf: toIsoString(report.openingAsOf),
    basis: report.basis,
    basisNote: report.basisNote,
    generatedAt: toIsoString(report.generatedAt),
    ratios: report.ratios.map(toRatioDto),
    leverage: toLeverageDto(report.leverage),
    notes: [...report.notes],
  };
}

function toTrendValueDto(value: RatioTrendValue): RatioTrendValueDto {
  return {
    key: value.key,
    value:
      value.value === null ? null : value.value.toFixed(decimalsFor(RATIO_COPY[value.key].unit)),
    display: value.value === null ? null : displayOf(value.value, RATIO_COPY[value.key].unit),
    unavailableLabel: value.unavailableLabel,
  };
}

function toTrendPointDto(point: RatioTrendPoint): RatioTrendPointDto {
  return {
    periodStart: toIsoString(point.periodStart),
    periodEnd: toIsoString(point.periodEnd),
    label: point.label,
    values: point.values.map(toTrendValueDto),
  };
}

export function toRatioTrendReportDto(report: RatioTrendReport): RatioTrendReportDto {
  return {
    generatedAt: toIsoString(report.generatedAt),
    points: report.points.map(toTrendPointDto),
  };
}
