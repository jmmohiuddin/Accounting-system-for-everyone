-- FR-70 / FR-80 — bring Vendor up to parity with Client, and give both
-- payment terms and a credit limit
--
-- ── What was wrong ─────────────────────────────────────────────────────
--
-- FR-80 says vendors mirror customers. They did not. `Client` carried
-- company name, phone, email, address, logo and notes with a
-- notes-updated timestamp; `Vendor` carried a name and one free-text
-- `contact_info` column. A business could record who its customers are and
-- essentially nothing about who it buys from.
--
-- Neither side could express PAYMENT TERMS or a CREDIT LIMIT at all, which
-- is FR-70's other half and the more consequential one: invoice due dates
-- were hardcoded to issue + 15 days (BR-10, `due-calculation.ts`'s
-- INVOICE_TERM_DAYS) and bill due dates were hand-typed on every bill, so
-- "Net 30" was unrepresentable in a system that computes AR and AP aging
-- from due dates.
--
-- ── Two product decisions, both ratified 2026-08-17 ────────────────────
--
-- These are recorded here rather than only in the service, because both are
-- decisions about DATA — one is the default this migration writes into
-- every existing row, and the other is about what a stored value means.
--
-- ═══ DECISION 1: payment terms default to NET 15, not Net 30 ═══════════
--
-- Net 30 is the commoner commercial default and it is the PRD's own
-- illustration. It is NOT what this column defaults to, and the reason is
-- that this default is retroactive: it lands on every client and vendor
-- that already exists, and their invoices' aging is computed from due
-- dates derived from it.
--
-- Aging buckets and overdue calculations are ALREADY IN USE. Re-deriving
-- due dates at Net 30 would change what the business has already been told
-- about data it has already recorded — invoices currently reported as
-- overdue would silently stop being overdue, and every AR aging figure the
-- owner has seen would move. That is not a better default; it is a
-- retrospective re-dating of history.
--
-- So: 15, which is exactly what BR-10 has done since the beginning, and
-- nothing moves. Net 30 remains available — it is a value to SET, per party,
-- for invoices raised from now on.
--
-- Note what this migration deliberately does NOT touch: `invoices.due_date`
-- is a STORED column, computed once at creation and never recomputed (see
-- its own schema comment). Existing invoices therefore keep the exact due
-- dates they already have with no backfill at all, which is the strongest
-- possible form of "nothing moves" — not a re-derivation that happens to
-- produce the same answer, but no re-derivation.
--
-- ═══ DECISION 2: a credit limit WARNS; it does not refuse ══════════════
--
-- The column is stored here; the behaviour lives in the service layer, and
-- the reasoning is recorded in both places because it is the argument that
-- will come up again for every future limit-shaped field.
--
-- A credit limit is a POLICY, not a physical impossibility. BR-19's money
-- floor refuses a posting because the cash genuinely is not there — the
-- transaction could not have happened. A customer exceeding their credit
-- limit is a business judgement, and the transaction DID happen. An
-- accounting system that refuses to record something that actually occurred
-- pushes the user to record it wrongly somewhere else, and that workaround
-- is what corrupts books.
--
-- So the service surfaces the breach as a clear warning naming the limit
-- and the overage, and lets the owner proceed.
--
-- NULL means NO LIMIT. That is why the column is nullable rather than
-- defaulted to zero: "no limit agreed" and "a limit of zero, cash only" are
-- different commercial facts and collapsing them would lose the difference.

-- ═══════════════════════════════════════════════════════════════════════
-- 1. Vendor — the six structured contact fields Client already had
-- ═══════════════════════════════════════════════════════════════════════
--
-- All nullable. Every existing vendor is valid as-is with no backfill, the
-- same way every pre-2026-08-09 client stayed valid when these landed
-- there. `contact_info` is NOT migrated away or dropped: Client kept its
-- own for exactly this reason, and a free-text field someone has typed into
-- is data, not a legacy artefact.

ALTER TABLE "vendors"
  ADD COLUMN "company_name" TEXT,
  ADD COLUMN "phone" TEXT,
  ADD COLUMN "email" TEXT,
  ADD COLUMN "address" TEXT,
  ADD COLUMN "logo_url" TEXT,
  ADD COLUMN "notes" TEXT,
  ADD COLUMN "notes_updated_at" TIMESTAMPTZ(3);

-- ═══════════════════════════════════════════════════════════════════════
-- 2. Payment terms on both parties
-- ═══════════════════════════════════════════════════════════════════════
--
-- NOT NULL with a default, rather than nullable: every party has terms,
-- even if they are the standard ones, and a NULL here would force every
-- reader to re-decide what "no terms recorded" means. The default is what
-- makes the column safe to add to existing rows — see DECISION 1.

ALTER TABLE "clients"
  ADD COLUMN "payment_term_days" INTEGER NOT NULL DEFAULT 15;

ALTER TABLE "vendors"
  ADD COLUMN "payment_term_days" INTEGER NOT NULL DEFAULT 15;

-- A term of zero days is real — "due on receipt" — so the floor is 0, not
-- 1. A negative term would place a due date before the document that
-- created it, which no aging calculation can interpret. The upper bound
-- guards against a typo (36500 = 100 years) becoming an invoice that is
-- never due; it is deliberately far above any real commercial term.
ALTER TABLE "clients"
  ADD CONSTRAINT "clients_payment_term_days_sane"
  CHECK ("payment_term_days" >= 0 AND "payment_term_days" <= 36500);

ALTER TABLE "vendors"
  ADD CONSTRAINT "vendors_payment_term_days_sane"
  CHECK ("payment_term_days" >= 0 AND "payment_term_days" <= 36500);

-- ═══════════════════════════════════════════════════════════════════════
-- 3. Credit limit on both parties
-- ═══════════════════════════════════════════════════════════════════════
--
-- Nullable — see DECISION 2 for why NULL is load-bearing rather than
-- merely convenient.

ALTER TABLE "clients"
  ADD COLUMN "credit_limit" DECIMAL(18,2);

ALTER TABLE "vendors"
  ADD COLUMN "credit_limit" DECIMAL(18,2);

-- Zero is permitted and meaningful ("cash only"); negative is not. A
-- negative limit has no reading at all — it would make every balance,
-- including a zero balance, a breach.
--
-- This is the one thing about a credit limit the DATABASE does enforce, and
-- it is worth being clear that it does not contradict DECISION 2: this
-- constrains the LIMIT's own value, never the transaction measured against
-- it. Nothing here can refuse an invoice.
ALTER TABLE "clients"
  ADD CONSTRAINT "clients_credit_limit_non_negative"
  CHECK ("credit_limit" IS NULL OR "credit_limit" >= 0);

ALTER TABLE "vendors"
  ADD CONSTRAINT "vendors_credit_limit_non_negative"
  CHECK ("credit_limit" IS NULL OR "credit_limit" >= 0);
