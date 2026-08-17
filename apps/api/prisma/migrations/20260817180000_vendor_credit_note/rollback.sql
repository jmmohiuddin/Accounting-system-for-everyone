-- Rollback for 20260817180000_vendor_credit_note
--
-- ── A GUARD FIRST, because this one can destroy financial records ──────
--
-- Every vendor credit note has a posted journal entry behind it, and that
-- entry is IMMUTABLE (Trigger 5). Dropping the table would leave those
-- entries in the ledger with nothing to explain them: Accounts Payable
-- reduced, a contra-expense credited, and no document on record saying why.
--
-- So this refuses rather than guessing, exactly as
-- 20260817130000's guard does. The remedy is not to relax it — it is that
-- real notes exist, and they must be REVERSED through the application
-- (which posts a proper reversal, leaving both entries on the record)
-- before the table that describes them can go.

DO $$
DECLARE stranded BIGINT;
BEGIN
  SELECT count(*) INTO stranded FROM "vendor_credit_notes";

  IF stranded > 0 THEN
    RAISE EXCEPTION
      'Cannot drop vendor_credit_notes: % note(s) exist, each with an immutable journal entry '
      'behind it. Dropping the table would leave those entries unexplained. Reverse the notes '
      'through the application first.',
      stranded
      USING ERRCODE = 'P0001';
  END IF;
END $$;

-- ── 1. The table, its constraints and its indexes ────────────────────
--
-- DROP TABLE takes the primary key, both indexes, the three foreign keys
-- and the CHECK with it — they exist only on this table.

DROP TABLE IF EXISTS "vendor_credit_notes";

DROP TYPE IF EXISTS "VendorCreditNoteKind";

-- ── 2. The two contra-expense accounts ───────────────────────────────
--
-- Removed only if NOTHING was ever posted to them. An account with journal
-- lines against it is not this migration's to delete: those lines are
-- immutable, and an account they reference must keep existing or every
-- report that resolves them breaks.
--
-- The guard above already refuses while any NOTE exists, but a note that
-- was reversed leaves its lines behind — reversal adds an opposite entry,
-- it never removes the original — so the accounts can legitimately still
-- carry history here. Left in place in that case, and harmlessly so: an
-- account nothing resolves is inert, whereas a missing one referenced by a
-- line is a broken read.

DELETE FROM "accounts"
 WHERE "code" IN ('5900', '5910')
   AND "system_role" IN ('PURCHASE_RETURNS', 'PURCHASE_DISCOUNTS')
   AND NOT EXISTS (
     SELECT 1 FROM "journal_lines" WHERE "journal_lines"."account_id" = "accounts"."id"
   );
