import type { ReportBasisDto } from '@nfos/shared';

/**
 * The header a statement's chrome actually reads — and the stopgap builder
 * for the reports whose endpoints do not ship one yet.
 *
 * ── Why this type exists ────────────────────────────────────────────────
 *
 * INV-18 is a rule about every statement, not about the four the Report
 * Service happens to head: "basis and period stated in the header of every
 * statement, always". Four report pages — Profit & Loss, VAT Summary, the
 * Founder Equity Statement and the Reconciliation Report — state no basis
 * and (two of them) no date at all, because `ProfitAndLossDto`,
 * `VatSummaryDto`, `FounderEquityStatementDto` and `ReconciliationReportDto`
 * carry no `header` field.
 *
 * `StatementHeaderDto` is structurally assignable to `StatementHeaderView`,
 * so the four Report Service statements keep passing their server-built
 * header verbatim and nothing about them changes. The other four build a
 * view here.
 *
 * ── What this is allowed to assert, and why (A6) ────────────────────────
 *
 * A6 forbids the client computing a financial figure. Nothing here is a
 * figure: the dates are the report's own dates echoed back, `generatedAt`
 * is a clock reading, and `basis` is the one thing that looks like a claim.
 *
 * It is a claim this build cannot get wrong. `ACCRUAL_BASIS` in the API's
 * `report-service/statement-support.ts` is a hard-coded constant with the
 * comment "Only the accrual basis is ever produced — the cash-basis filter
 * is a later slice and does not exist, so no report is allowed to claim
 * it." There is no code path in the product that produces a cash-basis
 * figure, so an accrual-basis header on a report drawn from the same posted
 * entries is a statement of fact rather than a client-side derivation.
 *
 * **This is still the wrong place for it.** The durable fix is those four
 * endpoints shipping a `header: StatementHeaderDto` built by `makeHeader()`
 * like every other statement, at which point the pages pass it through and
 * `reportHeaderView` is deleted. Until then a reader is better served by an
 * accurate basis line than by no basis line.
 */
export interface StatementHeaderView {
  basis: ReportBasisDto;
  /** Rendered verbatim beneath the title. Accounting-mode wording. */
  basisNote: string;
  /**
   * §13.3: "accrual" is a Tier 1 term, hard-banned in Simple mode, so a
   * basis note written in accounting English cannot be shown to a Simple
   * reader. Where a report supplies this, the header renders it instead in
   * Simple mode. Absent on a server header, whose note is the API's own
   * copy — see the note in this file's report.
   */
  simpleBasisNote?: string;
  asOf: string | null;
  comparativeAsOf: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  comparativePeriodStart: string | null;
  comparativePeriodEnd: string | null;
  /**
   * The date sentence for a report whose coverage is neither an as-at date
   * nor a period — the Founder Equity Statement runs since inception with
   * no date bound at all, and "As at today" would be a claim about data
   * coverage that the endpoint does not make.
   */
  coverage?: string | null;
  generatedAt: string;
}

/** Mirrors `ACCRUAL_BASIS_NOTE` in the API's `statement-support.ts`, kept
 * short because it is the client's own copy rather than the backend's. */
const ACCRUAL_BASIS_NOTE =
  'Accrual basis — revenue is reported when it is earned and expenses when they are ' +
  'incurred, whether or not the money has moved. This build produces no cash-basis view, ' +
  'so nothing here has been narrowed down to amounts actually settled in the period.';

/** The same fact without a single Tier 1 term (§13.3 bans "accrual",
 * "posting", "debit", "credit", "ledger" outright in Simple mode). */
const SIMPLE_BASIS_NOTE =
  'Figures here count work when it happens, not when the money moves. Nothing on this ' +
  'page has been narrowed down to money that actually arrived or went out in the period.';

export interface ReportHeaderInput {
  /** The report's own period, where it has one. */
  periodStart?: string | null;
  periodEnd?: string | null;
  /** The report's own as-at date, where it has one. */
  asOf?: string | null;
  /** For a report with neither — see `coverage` above. */
  coverage?: string | null;
  /** When these figures were produced, as an ISO instant. */
  generatedAt: string;
  /** A basis note specific to this report, where the general one would be
   * beside the point. Both wordings or neither. */
  basisNote?: string;
  simpleBasisNote?: string;
}

export function reportHeaderView(input: ReportHeaderInput): StatementHeaderView {
  return {
    basis: 'ACCRUAL',
    basisNote: input.basisNote ?? ACCRUAL_BASIS_NOTE,
    simpleBasisNote: input.simpleBasisNote ?? SIMPLE_BASIS_NOTE,
    asOf: input.asOf ?? null,
    comparativeAsOf: null,
    periodStart: input.periodStart ?? null,
    periodEnd: input.periodEnd ?? null,
    comparativePeriodStart: null,
    comparativePeriodEnd: null,
    coverage: input.coverage ?? null,
    generatedAt: input.generatedAt,
  };
}

/**
 * The moment a report's figures arrived from the backend, as an ISO
 * instant, for use as `generatedAt`.
 *
 * React Query's `dataUpdatedAt` is when the response landed — within
 * milliseconds of when the Report Service computed it, and unlike
 * `Date.now()` at render time it does not creep forward on every
 * re-render, so the footer of a report left open on screen keeps saying
 * when the figures on screen were produced.
 */
export function generatedAtFrom(dataUpdatedAt: number): string {
  return new Date(dataUpdatedAt).toISOString();
}
