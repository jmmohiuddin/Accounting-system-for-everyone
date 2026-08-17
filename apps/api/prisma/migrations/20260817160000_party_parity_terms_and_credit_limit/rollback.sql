-- Rollback for 20260817160000_party_parity_terms_and_credit_limit
--
-- Steps run in exact reverse order: constraints before the columns they
-- reference (a DROP COLUMN would otherwise be refused, or with CASCADE
-- would take them along silently, which is not a rollback anybody can
-- read), then the columns themselves.
--
-- ── What is and is not recoverable ────────────────────────────────────
--
-- The SCHEMA comes back exactly as it was.
--
-- The DATA in these columns does not, and cannot — there is no
-- pre-migration home to write a vendor's phone number or a client's credit
-- limit back to. Unlike some rollbacks in this project, none of it is
-- derivable or duplicated elsewhere: a payment term someone set to 30, a
-- credit limit someone agreed, and a vendor's address are all facts a
-- person entered and nothing else records. A rollback taken after parties
-- have been edited should be followed by a re-apply, and the values
-- re-entered.
--
-- ── What this rollback does NOT do, and must not ──────────────────────
--
-- It does not touch `invoices.due_date`. The forward migration did not
-- either — due dates are stored, computed once at creation, and were never
-- re-derived — so there is nothing here to undo. Any invoice raised while
-- the migration was applied keeps the due date it was issued with, which is
-- correct: the invoice was sent to a customer with that date on it, and the
-- customer's copy does not roll back.
--
-- That is worth stating explicitly, because the tempting "helpful" step
-- would be to re-date those invoices to issue + 15 to match the restored
-- BR-10 behaviour. That would rewrite what a business has already told its
-- customers, and it would move AR aging figures the owner has already seen
-- and acted on.

-- ── 1. The credit-limit constraints ──────────────────────────────────

ALTER TABLE "vendors"
  DROP CONSTRAINT IF EXISTS "vendors_credit_limit_non_negative";

ALTER TABLE "clients"
  DROP CONSTRAINT IF EXISTS "clients_credit_limit_non_negative";

-- ── 2. The payment-term constraints ──────────────────────────────────

ALTER TABLE "vendors"
  DROP CONSTRAINT IF EXISTS "vendors_payment_term_days_sane";

ALTER TABLE "clients"
  DROP CONSTRAINT IF EXISTS "clients_payment_term_days_sane";

-- ── 3. The credit-limit columns ──────────────────────────────────────

ALTER TABLE "vendors"
  DROP COLUMN IF EXISTS "credit_limit";

ALTER TABLE "clients"
  DROP COLUMN IF EXISTS "credit_limit";

-- ── 4. The payment-term columns ──────────────────────────────────────

ALTER TABLE "vendors"
  DROP COLUMN IF EXISTS "payment_term_days";

ALTER TABLE "clients"
  DROP COLUMN IF EXISTS "payment_term_days";

-- ── 5. Vendor's parity columns ───────────────────────────────────────
--
-- `contact_info` is NOT touched: it predates this migration, which never
-- migrated data out of it or dropped it.

ALTER TABLE "vendors"
  DROP COLUMN IF EXISTS "notes_updated_at",
  DROP COLUMN IF EXISTS "notes",
  DROP COLUMN IF EXISTS "logo_url",
  DROP COLUMN IF EXISTS "address",
  DROP COLUMN IF EXISTS "email",
  DROP COLUMN IF EXISTS "phone",
  DROP COLUMN IF EXISTS "company_name";
