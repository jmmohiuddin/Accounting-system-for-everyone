-- FR-87 — the vendor credit note
--
-- ── What was missing ───────────────────────────────────────────────────
--
-- The payables side had no way to reduce a debt except by paying it.
-- `bill-repository/types.ts` said so outright — "nothing reduces what is
-- owed here except paying it" — and the receivables side has had
-- `CreditNote` since the accrual conversion.
--
-- The consequence is ordinary and daily: a vendor credits returned goods,
-- and the bill stays fully owed. AP is overstated, AP aging shows money
-- that is not due, and the only way to clear it is to pay money that is
-- not owed and then chase a refund — a false payment recorded to work
-- around a missing document type.
--
-- ── This mirrors CreditNote; it does not invent a second shape ─────────
--
-- Same columns, same mandatory `reason`, same one-note-one-entry
-- uniqueness on `journal_entry_id`. Two document types that answer the same
-- question in two directions should be recognisable as each other, and the
-- receivables side's shape has already survived contact with credit-note
-- reversal and the settlement calculation.
--
-- ── TWO kinds, not three ───────────────────────────────────────────────
--
-- `CreditNoteKind` has BAD_DEBT_WRITE_OFF, SALES_RETURN, SALES_DISCOUNT.
-- The payables enum has only the latter two's analogues, and the omission
-- is deliberate rather than an oversight: a customer who will never pay is
-- YOUR loss to recognise, but a vendor you have decided not to pay is not
-- your gain to declare. Debt forgiveness requires the vendor's agreement
-- and is a different transaction on both sides. A member for it here would
-- let one party book the benefit unilaterally.

CREATE TYPE "VendorCreditNoteKind" AS ENUM ('PURCHASE_RETURN', 'PURCHASE_DISCOUNT');

CREATE TABLE "vendor_credit_notes" (
  "id"                    UUID NOT NULL,
  "bill_id"               UUID NOT NULL,
  "note_date"             DATE NOT NULL,
  "amount"                DECIMAL(18,2) NOT NULL,
  "kind"                  "VendorCreditNoteKind" NOT NULL,
  "reason"                TEXT NOT NULL,
  "journal_entry_id"      UUID NOT NULL,
  "created_by_founder_id" UUID NOT NULL,
  "created_at"            TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "vendor_credit_notes_pkey" PRIMARY KEY ("id")
);

-- One note, at most one entry. Mirrors `credit_notes_journal_entry_id_key`:
-- a second entry against one note would reduce the debt twice.
CREATE UNIQUE INDEX "vendor_credit_notes_journal_entry_id_key"
  ON "vendor_credit_notes" ("journal_entry_id");

CREATE INDEX "vendor_credit_notes_bill_id_idx" ON "vendor_credit_notes" ("bill_id");

ALTER TABLE "vendor_credit_notes"
  ADD CONSTRAINT "vendor_credit_notes_bill_id_fkey"
    FOREIGN KEY ("bill_id") REFERENCES "bills" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "vendor_credit_notes_journal_entry_id_fkey"
    FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "vendor_credit_notes_created_by_founder_id_fkey"
    FOREIGN KEY ("created_by_founder_id") REFERENCES "founders" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A note of zero reduces nothing and a negative one INCREASES the debt,
-- which is what a further bill is for. Mirrors
-- `receipt_allocations_amount_positive`.
ALTER TABLE "vendor_credit_notes"
  ADD CONSTRAINT "vendor_credit_notes_amount_positive" CHECK ("amount" > 0);

-- ═══════════════════════════════════════════════════════════════════════
-- The two contra-expense accounts this needs, which never existed
-- ═══════════════════════════════════════════════════════════════════════
--
-- `AccountRole` has carried PURCHASE_RETURNS and PURCHASE_DISCOUNTS since
-- the semantic-roles migration, and NO ACCOUNT HAS EVER HELD EITHER. So
-- `accountResolver.resolve('PURCHASE_RETURNS')` has always thrown; nothing
-- noticed, because nothing called it. FR-87 is the first caller, which is
-- how the gap surfaced.
--
-- They are EXPENSE-typed contra accounts, the payables mirror of 4900/4910
-- (which are REVENUE-typed contra-revenue). A purchase return reduces what
-- a period cost.
--
-- ── Why the posting credits these rather than the original expense ────
--
-- Crediting the account the bill originally hit would restate a period that
-- may already be CLOSED — and Trigger 10 would refuse the entry outright if
-- it were dated back there. What actually happened is that the business
-- owes less now; that is a current-period fact, and these accounts are
-- where it belongs.
--
-- Idempotent, and it must be: `prisma migrate deploy` runs this once, but
-- the seed also declares both accounts for a database built fresh, and the
-- two must not collide.

INSERT INTO "accounts" ("id", "code", "name", "type", "system_role",
                        "income_statement_class", "cash_flow_class",
                        "is_contra", "is_system", "created_at")
SELECT gen_random_uuid(), '5900', 'Purchase Returns', 'EXPENSE', 'PURCHASE_RETURNS',
       'OPERATING', 'OPERATING', true, true, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "accounts" WHERE "code" = '5900')
  AND NOT EXISTS (SELECT 1 FROM "accounts" WHERE "system_role" = 'PURCHASE_RETURNS');

INSERT INTO "accounts" ("id", "code", "name", "type", "system_role",
                        "income_statement_class", "cash_flow_class",
                        "is_contra", "is_system", "created_at")
SELECT gen_random_uuid(), '5910', 'Purchase Discounts', 'EXPENSE', 'PURCHASE_DISCOUNTS',
       'OPERATING', 'OPERATING', true, true, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "accounts" WHERE "code" = '5910')
  AND NOT EXISTS (SELECT 1 FROM "accounts" WHERE "system_role" = 'PURCHASE_DISCOUNTS');
