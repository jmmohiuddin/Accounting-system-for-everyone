-- Rollback for 20260817140000_fiscal_period_grid
--
-- Steps run in exact reverse order: Trigger 10's function body first (it must
-- go back before the columns it never referenced are dropped, so that the
-- restored definition is compiled against the pre-migration table), then the
-- index, the constraints, the columns, and finally the enum type — which can
-- only be dropped once no column uses it.
--
-- ── What is and is not recoverable ────────────────────────────────────────
--
-- The SCHEMA comes back exactly as it was. The DATA in the five new columns
-- does not, and cannot: `period_type`, `fiscal_year`, `closed_at`,
-- `closed_by_founder_id`, `locked_by_founder_id`, `reopened_at` and
-- `reopen_reason` have no pre-migration home to be written back to. That is
-- an acceptable loss and not a silent one:
--
--   * `period_type` and `fiscal_year` are DERIVABLE. Every pre-migration row
--     was a statutory year, and the forward migration recomputes both from
--     `period_start` on re-apply — a rollback followed by a re-apply restores
--     them identically for those rows.
--   * `closed_at`, `closed_by_founder_id` and `locked_by_founder_id` are
--     redundant with the audit trail: `close.entriesPosted` and
--     `close.periodLocked` are chained events carrying the same actor and the
--     same instant, and `close_period_runs` carries `completed_at` and
--     `started_by_founder_id`. Nothing becomes unknowable.
--   * `reopened_at` and `reopen_reason` are likewise a copy of the chained
--     `close.periodReopened` event, which is where they were the ONLY record
--     before this migration existed.
--
-- What genuinely disappears is any period grid created after the migration.
-- Those rows survive the rollback (no row is deleted here) — they simply lose
-- their granularity and their year label, and the overlap constraint stops
-- protecting them. A rollback taken after a fiscal year has been opened
-- should therefore be followed by a re-apply, not left in place.

-- ── 1. Trigger 10 — restore the original tie-break ───────────────────────
--
-- Byte-for-byte the definition installed by
-- 20260817060000_fiscal_period_lock_enforcement, including its comments'
-- claims. `ORDER BY fp.period_start DESC LIMIT 1` is ambiguous when two
-- periods containing the date start on the same day — which is precisely why
-- the forward migration refined it — but a rollback restores what was there,
-- not an improvement on it.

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
   ORDER BY fp.period_start DESC
   LIMIT 1;

  IF v_period_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF v_period_status IN ('CLOSED', 'LOCKED') THEN
    RAISE EXCEPTION
      'PL-01 violation: entry_date % falls in fiscal period % (% to %), which is %. '
      'No posting is accepted into a closed or locked period; post the correction in '
      'the current open period as a prior-period adjustment instead.',
      NEW.entry_date, v_period_id, v_period_start, v_period_end, v_period_status
      USING ERRCODE = 'P0009';
  END IF;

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

-- ── 2. The grid's read index ─────────────────────────────────────────────

DROP INDEX IF EXISTS "fiscal_periods_fiscal_year_period_start_idx";

-- ── 3. The non-overlap constraints ───────────────────────────────────────
--
-- Dropped before `period_type`, which their WHERE clauses reference — a
-- DROP COLUMN would otherwise be refused (or, with CASCADE, would take them
-- with it silently, which is not a rollback anybody can read).

ALTER TABLE "fiscal_periods"
  DROP CONSTRAINT IF EXISTS "fiscal_periods_no_overlap_year",
  DROP CONSTRAINT IF EXISTS "fiscal_periods_no_overlap_quarter",
  DROP CONSTRAINT IF EXISTS "fiscal_periods_no_overlap_month";

-- ── 4. The columns ───────────────────────────────────────────────────────

ALTER TABLE "fiscal_periods"
  DROP COLUMN IF EXISTS "reopen_reason",
  DROP COLUMN IF EXISTS "reopened_at",
  DROP COLUMN IF EXISTS "locked_by_founder_id",
  DROP COLUMN IF EXISTS "closed_by_founder_id",
  DROP COLUMN IF EXISTS "closed_at",
  DROP COLUMN IF EXISTS "fiscal_year",
  DROP COLUMN IF EXISTS "period_type";

-- ── 5. The enum type ─────────────────────────────────────────────────────

DROP TYPE IF EXISTS "FiscalPeriodType";
