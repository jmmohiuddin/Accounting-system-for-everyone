-- Line-shape and range CHECK constraints (Document 3 §6.1, invariant INV-04)
--
-- ── The finding this closes ─────────────────────────────────────────────
--
-- The database had ZERO check constraints. Not "the wrong ones" — none, on
-- any table. Document 3 §6.1 specifies several, and principle A3 is explicit
-- that "an invariant enforceable by a database constraint is enforced by
-- one; service validation is defence in depth, not the authority."
--
-- Verified empirically before writing this, because inspection is not
-- evidence. All three of these INSERTs were accepted:
--
--   debit = -500.00, credit = 0        a negative amount
--   debit =  700.00, credit = 700.00   both sides at once
--   debit =    0.00, credit = 0.00     neither side
--
-- The middle one is the instructive case: it BALANCES within itself, so
-- Trigger 1 (BR-01) has nothing to object to, and the entry containing it
-- passes every existing check while meaning nothing. `validateLines()` in
-- the posting service rejects all three — but that is application code, and
-- it protects only the paths that go through it. A CSV import, a correction
-- run by hand, a future engine, or the accrual backfill would each have been
-- free to write a line the ledger cannot interpret.
--
-- This is the same shape as two findings already recorded on this project:
-- a trigger file everyone believed was applied and was not, and a
-- verification function that existed and was never called. A guarantee
-- believed to exist and absent is worse than one known to be missing.
--
-- ── Scope ──────────────────────────────────────────────────────────────
--
-- Only §6.1's constraints for tables that EXIST today. The ownership-percent
-- and inventory-quantity constraints are deliberately not here: `Owner` and
-- `InventoryLayer` do not exist yet, and they ship with those models.

-- INV-04, first half: an amount is never negative. A negative debit is not a
-- credit — it is a number that makes every balance derived from it wrong,
-- silently, in a direction nobody is looking.
ALTER TABLE "journal_lines"
  ADD CONSTRAINT "journal_lines_amounts_non_negative"
  CHECK ("debit" >= 0 AND "credit" >= 0);

-- INV-04, second half: EXACTLY one side carries the amount. `<>` on two
-- booleans is XOR, so this rejects both-zero and both-non-zero in one
-- expression. A line with a value on both sides is not a compound entry —
-- a compound entry is several LINES (AC-062) — it is a line whose direction
-- is undefined.
ALTER TABLE "journal_lines"
  ADD CONSTRAINT "journal_lines_exactly_one_side"
  CHECK (("debit" = 0) <> ("credit" = 0));

-- A period that ends before it begins contains no days, so every report
-- bounded by it silently returns nothing rather than failing.
ALTER TABLE "fiscal_periods"
  ADD CONSTRAINT "fiscal_periods_end_not_before_start"
  CHECK ("period_end" >= "period_start");

-- Registers added by the accrual/close round. Each of these is divided by,
-- or accumulated into, a figure that reaches a financial statement:
-- period_count is F-43/F-44's divisor, and a zero would be a division by
-- zero at release time rather than at entry time.
ALTER TABLE "prepaid_items"
  ADD CONSTRAINT "prepaid_items_period_count_positive"
  CHECK ("period_count" > 0 AND "total_amount" > 0);

ALTER TABLE "deferred_revenue_items"
  ADD CONSTRAINT "deferred_revenue_items_period_count_positive"
  CHECK ("period_count" > 0 AND "total_amount" > 0);

ALTER TABLE "loans"
  ADD CONSTRAINT "loans_principal_and_term_positive"
  CHECK ("principal" > 0 AND "term_months" > 0 AND "interest_rate" >= 0);

-- An allocation of zero settles nothing and an allocation of a negative
-- amount un-settles an invoice, which is what a credit note is for.
ALTER TABLE "receipt_allocations"
  ADD CONSTRAINT "receipt_allocations_amount_positive"
  CHECK ("amount_applied" > 0);

ALTER TABLE "payment_allocations"
  ADD CONSTRAINT "payment_allocations_amount_positive"
  CHECK ("amount_applied" > 0);
