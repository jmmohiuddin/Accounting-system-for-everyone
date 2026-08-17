-- Fiscal Period Lock Enforcement
--
-- Closes audit finding AUD-04 and invariant INV-14.
--
-- The FiscalPeriod model has existed since Phase 1A with OPEN/LOCKED status
-- and a lockedAt timestamp, and NOTHING IN THE CODEBASE HAS EVER CONSULTED
-- IT. A repository-wide search found exactly two references: the repository's
-- own definition and its own test. `findContaining()` was written and never
-- called. Meanwhile `entry_date` is freely backdatable. The consequence is
-- that a published statement was never reproducible — anyone could post into
-- a period that had already been reported on, and nothing anywhere objected.
--
-- TR-PER-01 requires this be enforced by a DATABASE TRIGGER, not only in
-- service code, "because imports, scheduled jobs and future code paths must
-- all be covered". Service validation is defence in depth (principle A3); the
-- trigger is the authority.

-- ── Schema ──────────────────────────────────────────────────────────────

-- Two new statuses. CLOSING is the transient state during the close
-- workflow (TR-PER-02); CLOSED is a completed close that has not yet been
-- permanently locked.
ALTER TYPE "FiscalPeriodStatus" ADD VALUE 'CLOSING';
ALTER TYPE "FiscalPeriodStatus" ADD VALUE 'CLOSED';

-- Marks the two entry kinds a CLOSING period still accepts (AC-186, FR-142).
ALTER TABLE "journal_entries"
  ADD COLUMN "is_adjusting" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "is_closing" BOOLEAN NOT NULL DEFAULT false;

-- Every posting path filters entries by the period their entry_date falls in.
CREATE INDEX "fiscal_periods_period_start_period_end_idx"
  ON "fiscal_periods" ("period_start", "period_end");

-- ── Trigger 10 — Fiscal Period Lock ─────────────────────────────────────
--
-- NUMBERING CAUTION (RK-12). "Trigger 10" is N-FOS's own execution-order
-- numbering, continuing 1–9. Document 3 §6.2 calls this same rule **T-07**
-- in its target scheme, and the two schemes do NOT correspond elsewhere
-- (N-FOS's Trigger 5 is immutability; Document 3's T-03 is). Always say
-- which scheme is meant.
--
-- ERRCODE P0009 — the next free code after P0001–P0008. TR-DB-01 requires
-- every trigger to raise a DISTINCT code, because the application maps by
-- code and never by message substring.
--
-- Note the status comparison is `::text`, not an enum literal. PostgreSQL
-- forbids USING an enum value added by `ALTER TYPE ... ADD VALUE` in the
-- same transaction that added it, and Prisma runs each migration in one
-- transaction — comparing as text sidesteps that entirely and is why this
-- migration can add the statuses and the trigger together.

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

  -- No period covers this date. Deliberately ALLOWED, not rejected.
  --
  -- TR-PER-01's rule is "no posting is accepted into a CLOSED or LOCKED
  -- period" — it says nothing about dates no period covers, and only one
  -- fiscal period is seeded today. Rejecting here would make every entry
  -- outside the current statutory year fail, which is a different and much
  -- larger behavioural change than the one this trigger is for. Requiring a
  -- period to exist becomes enforceable once the period grid is generated at
  -- business setup (FR-01); until then it would reject correct backdated
  -- entries and teach users to distrust the lock.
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

-- BEFORE INSERT on entries, not on lines: the period is a property of the
-- ENTRY's date, so one check per entry is both sufficient and cheaper than
-- one per line. Not deferred — nothing about an entry's own entry_date can
-- become valid later in the same transaction, so there is nothing to wait
-- for (contrast Triggers 1 and 4, which genuinely cannot judge until every
-- line exists).
CREATE TRIGGER trg_10_fiscal_period_lock
  BEFORE INSERT ON journal_entries
  FOR EACH ROW
  EXECUTE FUNCTION enforce_fiscal_period_lock();
