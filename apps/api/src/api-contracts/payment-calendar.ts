import { z } from 'zod';
import { toIsoString, toMoneyString } from './common.js';
import type {
  CalendarWeek,
  MoneyInEntry,
  MoneyOutEntry,
  MoneyYouHaveNow,
  PaymentCalendar,
  Shortfall,
} from '../services/payment-calendar-service/types.js';

/**
 * Wire contract for the payment calendar (FR-86).
 *
 * ── Why the shapes live here and not in `@nfos/shared` ──────────────────
 *
 * Every other module defines its DTO interfaces in `packages/shared` and
 * its Zod mirrors in `routes/shared-schemas.ts`. Both of those are files
 * several workstreams are editing at once, and this module is being built
 * alongside them. The Verification Report set the precedent for a
 * self-contained contract (`routes/verification.ts` declares its response
 * schema inline and `apps/web` hand-keeps the type) and this follows it
 * one step further: schemas AND mappers in one file, so the module can be
 * moved into the shared package later as a single, mechanical change.
 * Recorded as a known deviation, not as a preference.
 *
 * ── Two rules the schemas themselves enforce ────────────────────────────
 *
 * 1. `MoneyString` is signed. A running balance genuinely goes negative on
 *    this screen and that is the screen working, so the pattern admits a
 *    leading minus — unlike an amount field, which never carries one
 *    because direction is decided by which list an entry is in.
 * 2. `basis` is on EVERY entry and is not optional. The response schema is
 *    enforced by the serializer, so an entry that lost its basis would be
 *    rejected rather than silently shipped as a bare number the reader
 *    would take for a fact.
 */

/** Signed — see rule 1 above. Amounts never use the sign; balances do. */
const MoneyString = z.string().regex(/^-?\d+\.\d{2}$/);
const IsoDateString = z.string();

export const PaymentCalendarBasisSchema = z.enum(['RECORDED', 'EXPECTED']);

export const MoneyOutEntryDtoSchema = z.object({
  id: z.string(),
  kind: z.enum(['BILL', 'SUBSCRIPTION_RENEWAL', 'LOAN_REPAYMENT']),
  dueDate: IsoDateString,
  name: z.string(),
  detail: z.string(),
  amount: MoneyString,
  basis: PaymentCalendarBasisSchema,
  overdue: z.boolean(),
  href: z.string(),
});

export const MoneyInEntryDtoSchema = z.object({
  id: z.string(),
  dueDate: IsoDateString,
  name: z.string(),
  detail: z.string(),
  amount: MoneyString,
  /** Literal, not the union — there is no recorded future receipt, and the
   * wire contract is where that is stated to every client at once. */
  basis: z.literal('EXPECTED'),
  overdue: z.boolean(),
  href: z.string(),
});

export const MoneyLocationBalanceDtoSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  balance: MoneyString,
});

export const MoneyYouHaveNowDtoSchema = z.object({
  total: MoneyString,
  locations: z.array(MoneyLocationBalanceDtoSchema),
});

export const CalendarWeekDtoSchema = z.object({
  startDate: IsoDateString,
  endDate: IsoDateString,
  goingOut: MoneyString,
  comingInExpected: MoneyString,
  moneyLeftIfNobodyPaysYou: MoneyString,
  moneyLeftIfEveryonePays: MoneyString,
});

export const ShortfallDtoSchema = z.object({
  weekStartDate: IsoDateString,
  weekEndDate: IsoDateString,
  shortBy: MoneyString,
  coveredIfEveryonePays: z.boolean(),
});

export const PaymentCalendarDtoSchema = z.object({
  generatedAt: IsoDateString,
  from: IsoDateString,
  to: IsoDateString,
  moneyYouHaveNow: MoneyYouHaveNowDtoSchema,
  totalGoingOut: MoneyString,
  totalGoingOutRecorded: MoneyString,
  totalGoingOutExpected: MoneyString,
  totalAlreadyOverdue: MoneyString,
  totalComingInExpected: MoneyString,
  weeks: z.array(CalendarWeekDtoSchema),
  moneyOut: z.array(MoneyOutEntryDtoSchema),
  moneyIn: z.array(MoneyInEntryDtoSchema),
  shortfall: ShortfallDtoSchema.nullable(),
  limitations: z.array(z.string()),
});

export type PaymentCalendarDto = z.infer<typeof PaymentCalendarDtoSchema>;
export type MoneyOutEntryDto = z.infer<typeof MoneyOutEntryDtoSchema>;
export type MoneyInEntryDto = z.infer<typeof MoneyInEntryDtoSchema>;
export type CalendarWeekDto = z.infer<typeof CalendarWeekDtoSchema>;

function toMoneyOutEntryDto(entry: MoneyOutEntry): MoneyOutEntryDto {
  return {
    id: entry.id,
    kind: entry.kind,
    dueDate: toIsoString(entry.dueDate),
    name: entry.name,
    detail: entry.detail,
    amount: toMoneyString(entry.amount),
    basis: entry.basis,
    overdue: entry.overdue,
    href: entry.href,
  };
}

function toMoneyInEntryDto(entry: MoneyInEntry): MoneyInEntryDto {
  return {
    id: entry.id,
    dueDate: toIsoString(entry.dueDate),
    name: entry.name,
    detail: entry.detail,
    amount: toMoneyString(entry.amount),
    basis: entry.basis,
    overdue: entry.overdue,
    href: entry.href,
  };
}

function toMoneyYouHaveNowDto(money: MoneyYouHaveNow) {
  return {
    total: toMoneyString(money.total),
    locations: money.locations.map((location) => ({
      id: location.id,
      name: location.name,
      balance: toMoneyString(location.balance),
    })),
  };
}

function toCalendarWeekDto(week: CalendarWeek): CalendarWeekDto {
  return {
    startDate: toIsoString(week.startDate),
    endDate: toIsoString(week.endDate),
    goingOut: toMoneyString(week.goingOut),
    comingInExpected: toMoneyString(week.comingInExpected),
    moneyLeftIfNobodyPaysYou: toMoneyString(week.moneyLeftIfNobodyPaysYou),
    moneyLeftIfEveryonePays: toMoneyString(week.moneyLeftIfEveryonePays),
  };
}

function toShortfallDto(shortfall: Shortfall) {
  return {
    weekStartDate: toIsoString(shortfall.weekStartDate),
    weekEndDate: toIsoString(shortfall.weekEndDate),
    shortBy: toMoneyString(shortfall.shortBy),
    coveredIfEveryonePays: shortfall.coveredIfEveryonePays,
  };
}

export function toPaymentCalendarDto(calendar: PaymentCalendar): PaymentCalendarDto {
  return {
    generatedAt: toIsoString(calendar.generatedAt),
    from: toIsoString(calendar.from),
    to: toIsoString(calendar.to),
    moneyYouHaveNow: toMoneyYouHaveNowDto(calendar.moneyYouHaveNow),
    totalGoingOut: toMoneyString(calendar.totalGoingOut),
    totalGoingOutRecorded: toMoneyString(calendar.totalGoingOutRecorded),
    totalGoingOutExpected: toMoneyString(calendar.totalGoingOutExpected),
    totalAlreadyOverdue: toMoneyString(calendar.totalAlreadyOverdue),
    totalComingInExpected: toMoneyString(calendar.totalComingInExpected),
    weeks: calendar.weeks.map(toCalendarWeekDto),
    moneyOut: calendar.moneyOut.map(toMoneyOutEntryDto),
    moneyIn: calendar.moneyIn.map(toMoneyInEntryDto),
    shortfall: calendar.shortfall ? toShortfallDto(calendar.shortfall) : null,
    limitations: [...calendar.limitations],
  };
}
