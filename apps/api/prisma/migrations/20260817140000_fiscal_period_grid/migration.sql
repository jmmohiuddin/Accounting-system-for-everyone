-- Fiscal period grid — creation, granularity, and non-overlap
--
-- Closes the gap that made FR-146 impossible: THERE IS NO WAY TO CREATE A
-- FISCAL PERIOD. `FiscalPeriodRepository` has `findAll`, `findById`,
-- `findContaining` and `updateStatus` and no `create`; the only period that
-- has ever existed is one row written by `prisma/seed.ts`. Once the seeded
-- statutory year ends, the business cannot keep books — the only reason the
-- system does not simply stop is Trigger 10's deliberate carve-out for dates
-- no period covers, which that trigger's own comment marks as temporary
-- "until the period grid is generated at business setup".
--
-- This migration supplies what the grid needs:
--
--   * `period_type`  — the granularity of a grid (TRD §4.6: MONTH|QUARTER|YEAR).
--   * `fiscal_year`  — the grouping key that makes "the final period of a
--                      year" answerable, which is the whole of FR-146.
--   * `closed_at` / `closed_by_founder_id` / `locked_by_founder_id` /
--     `reopened_at` / `reopen_reason` — the audit columns TRD §4.6 lists and
--     the schema never had. `reopenPeriod` recorded its reason ONLY in an
--     audit event, so the period row could not say it had ever been reopened.
--   * a NON-OVERLAP constraint, in the database (principle A3).
--
-- ── The non-overlap constraint is partitioned by period_type, deliberately ─
--
-- `FiscalPeriodRepository.findContaining`'s interface says "at most one row
-- can ever match, since fiscal periods are contiguous and non-overlapping by
-- construction". Its IMPLEMENTATION says the opposite, and the implementation
-- is the one telling the truth: the seeded chart holds a whole statutory
-- YEAR, a month-end close (FR-140, PRD §17.6) needs monthly periods, and a
-- September date is then contained by both. Trigger 10 already resolves that
-- overlap rather than forbidding it, and the entire close test suite is built
-- on it.
--
-- So a blanket "no two periods may overlap" would be enforcing a rule this
-- system does not follow, and would reject its own seed data the moment a
-- month grid was opened. What IS invariably true — and what makes a grid a
-- grid — is that two periods of the SAME granularity never overlap. That is
-- what is enforced here, per type, and it gives the guarantee every caller
-- actually depends on: within one grid, a date falls in exactly one period.
--
-- Three partial EXCLUDE constraints rather than one composite constraint over
-- (period_type, daterange), because the composite form needs the btree_gist
-- extension for the enum's `=` operator, and `CREATE EXTENSION` requires
-- rights the production role may not have. Three constraints need no
-- extension at all, and each one names the grid it protects.
--
-- ── What is NOT enforced here, and why ────────────────────────────────────
--
-- CONTIGUITY (no gaps between consecutive periods) is not a constraint,
-- because it cannot be one: it is a statement about a row and its NEIGHBOUR,
-- and no CHECK or EXCLUDE can see another row. Enforcing it would take a
-- constraint trigger that fires on every insert, which would also reject
-- every legitimate one-off period the existing tests and fixtures create.
-- Contiguity is instead guaranteed at the only place periods are created:
-- `CloseService.openFiscalYear` generates a grid whose rows are computed to
-- abut, all in one transaction, and refuses to open a year that already has
-- periods in it. The database guarantees no overlap; the generator
-- guarantees no gap.

-- ── 1. Granularity ───────────────────────────────────────────────────────

CREATE TYPE "FiscalPeriodType" AS ENUM ('MONTH', 'QUARTER', 'YEAR');

-- Added with a DEFAULT of 'YEAR' so the backfill is the column default
-- itself: every row that exists when this runs is a whole statutory year
-- (that is the only kind `seed.ts` has ever written). The default is then
-- moved to 'MONTH' in step 4, which is what a newly created period is unless
-- it says otherwise.
ALTER TABLE "fiscal_periods"
  ADD COLUMN "period_type" "FiscalPeriodType" NOT NULL DEFAULT 'YEAR';

-- ── 2. Grouping key ──────────────────────────────────────────────────────

ALTER TABLE "fiscal_periods"
  ADD COLUMN "fiscal_year" INTEGER;

-- Bangladesh's statutory year runs 1 July to 30 June (seed.ts), and a fiscal
-- year is labelled by the calendar year it STARTS in: 2026-07-01 to
-- 2027-06-30 is fiscal year 2026. A date in January therefore belongs to the
-- year that began the previous July, hence the `- 1`.
UPDATE "fiscal_periods"
   SET "fiscal_year" = CASE
         WHEN EXTRACT(MONTH FROM "period_start") >= 7
           THEN EXTRACT(YEAR FROM "period_start")::int
           ELSE EXTRACT(YEAR FROM "period_start")::int - 1
       END;

-- ── 3. Audit columns (TRD §4.6, FR-144) ──────────────────────────────────
--
-- Plain UUID columns with no foreign key to `founders`, matching every other
-- actor column in this schema (`journal_entries.created_by_founder_id`,
-- `close_period_runs.started_by_founder_id`): a founder row is never deleted,
-- and an FK here would give the ledger a reason to refuse one if it ever were.

ALTER TABLE "fiscal_periods"
  ADD COLUMN "closed_at" TIMESTAMPTZ(3),
  ADD COLUMN "closed_by_founder_id" UUID,
  ADD COLUMN "locked_by_founder_id" UUID,
  ADD COLUMN "reopened_at" TIMESTAMPTZ(3),
  ADD COLUMN "reopen_reason" TEXT;

-- ── 4. New periods default to MONTH ──────────────────────────────────────

ALTER TABLE "fiscal_periods"
  ALTER COLUMN "period_type" SET DEFAULT 'MONTH';

-- ── 5. Non-overlap, within a granularity ─────────────────────────────────
--
-- `daterange(period_start, period_end, '[]')` is INCLUSIVE at both ends,
-- matching how every reader treats a period: Trigger 10 tests
-- `entry_date >= period_start AND entry_date <= period_end`, and a June
-- period ending 2026-06-30 contains the 30th. A half-open range would let
-- 2026-06-01..2026-06-30 and 2026-06-30..2026-07-31 coexist, and a posting on
-- the 30th would fall in two periods of the same grid.

ALTER TABLE "fiscal_periods"
  ADD CONSTRAINT "fiscal_periods_no_overlap_month"
    EXCLUDE USING gist (daterange("period_start", "period_end", '[]') WITH &&)
    WHERE ("period_type" = 'MONTH');

ALTER TABLE "fiscal_periods"
  ADD CONSTRAINT "fiscal_periods_no_overlap_quarter"
    EXCLUDE USING gist (daterange("period_start", "period_end", '[]') WITH &&)
    WHERE ("period_type" = 'QUARTER');

ALTER TABLE "fiscal_periods"
  ADD CONSTRAINT "fiscal_periods_no_overlap_year"
    EXCLUDE USING gist (daterange("period_start", "period_end", '[]') WITH &&)
    WHERE ("period_type" = 'YEAR');

-- ── 6. The grid's own read path ──────────────────────────────────────────
--
-- "Every period of fiscal year N, in date order" is the query the year-end
-- rollforward asks, and the one `openFiscalYear` asks to refuse a year that
-- is already open.

CREATE INDEX "fiscal_periods_fiscal_year_period_start_idx"
  ON "fiscal_periods" ("fiscal_year", "period_start");

-- ── 7. Trigger 10 — a deterministic tie-break ────────────────────────────
--
-- This replaces the function body added by
-- 20260817060000_fiscal_period_lock_enforcement. The RULE is unchanged, in
-- both directions: CLOSED and LOCKED still reject every posting, CLOSING
-- still admits only adjusting and closing entries, a date no period covers is
-- still allowed, and the error messages and ERRCODE P0009 are byte-identical.
-- Only the ORDER BY that picks WHICH period a date falls in changes.
--
-- It has to. "Most specific wins" was expressed as `ORDER BY period_start
-- DESC LIMIT 1`, which works only while a nested period starts strictly after
-- its enclosing one. A generated grid breaks exactly that: the first MONTH of
-- fiscal year 2026 starts 2026-07-01, and so does the YEAR period containing
-- it. `period_start DESC` is then a tie, PostgreSQL may return either row,
-- and the period governing a 1 July posting would depend on the plan.
--
-- Adding the SPAN as the tie-break states "most specific" directly — the
-- shortest period containing the date wins — and is a strict refinement:
-- wherever the old ordering was unambiguous it produces the same row.
-- `FiscalPeriodRepository.findContaining` sorts identically, because the
-- service and the database disagreeing about which period a date belongs to
-- is the worst possible place for a disagreement.

CREATE OR REPLACE FUNCTION enforce_fiscal_period_lock()
RETURNS TRIGGER AS $$
DECLARE
  v_period_id     uuid;
  v_period_status text;
  v_period_start  date;
  v_period_end    date;
BEGIN
  SELECT fp.id, fp.status::text, fp.period_start, fp.period_end
    INTO v_period_id, v_period_status, v_period_start, v_period_end
    FROM fiscal_periods fp
   WHERE NEW.entry_date >= fp.period_start
     AND NEW.entry_date <= fp.period_end
   ORDER BY (fp.period_end - fp.period_start) ASC, fp.period_start DESC
   LIMIT 1;

  -- No period covers this date. Deliberately ALLOWED, not rejected.
  --
  -- TR-PER-01's rule is "no posting is accepted into a CLOSED or LOCKED
  -- period" — it says nothing about dates no period covers. Rejecting here
  -- would make every entry outside an opened fiscal year fail, which is a
  -- different and much larger behavioural change than the one this trigger is
  -- for. `CloseService.openFiscalYear` is what will eventually make requiring
  -- a period reasonable; until every year in use has a grid, rejecting would
  -- turn correct backdated entries away and teach users to distrust the lock.
  IF v_period_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- CLOSED and LOCKED reject everything, from every path.
  IF v_period_status IN ('CLOSED', 'LOCKED') THEN
    RAISE EXCEPTION
      'PL-01 violation: entry_date % falls in fiscal period % (% to %), which is %. '
      'No posting is accepted into a closed or locked period; post the correction in '
      'the current open period as a prior-period adjustment instead.',
      NEW.entry_date, v_period_id, v_period_start, v_period_end, v_period_status
      USING ERRCODE = 'P0009';
  END IF;

  -- CLOSING is the transient state during the close workflow (TR-PER-02):
  -- ordinary business postings are already shut out, but the close's own
  -- adjusting and closing entries still have to land.
  IF v_period_status = 'CLOSING' AND NOT (NEW.is_adjusting OR NEW.is_closing) THEN
    RAISE EXCEPTION
      'PL-02 violation: fiscal period % (% to %) is closing. Only adjusting and '
      'closing entries may post while a period is being closed.',
      v_period_id, v_period_start, v_period_end
      USING ERRCODE = 'P0009';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
