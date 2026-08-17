-- FR-70 — record what was true about a client's credit limit when an
-- invoice was raised
--
-- ── Why anything is stored at all ──────────────────────────────────────
--
-- The credit limit warns and never refuses (ruled 2026-08-17; see
-- 20260817160000 DECISION 2 for that reasoning). A warning that exists only
-- in one HTTP response is gone the moment the tab closes, and the question
-- somebody actually asks later is "was this invoice raised over the limit?"
--
-- That question CANNOT be answered by re-deriving it. Both inputs move: the
-- client's limit can be renegotiated, and their outstanding balance changes
-- with every receipt and credit note. Re-computing tomorrow answers a
-- different question than the one that was asked. A control whose breaches
-- leave no trace is a gesture rather than a control, so the moment is
-- snapshotted.
--
-- ── The boundary, stated so it does not grow ───────────────────────────
--
-- Three columns, holding only what cannot be re-derived. Ruled 2026-08-17.
-- Deliberately NOT built, and none of it should arrive as a follow-on to
-- this migration:
--
--   * no breach log, table or history — the INVOICE is the record, and it
--     already carries its own date and author;
--   * no read model, report, dashboard tile or aggregate over breaches;
--   * nothing that CONSULTS these columns to make a later decision. They
--     are evidence, not an input. Nothing may read them to refuse, gate or
--     score anything.
--
-- Each of those is a feature about credit control. FR-70 asks for a limit
-- that warns. If credit control is wanted, it should arrive as its own
-- requirement rather than accrete here.

-- ═══════════════════════════════════════════════════════════════════════
-- 1. The snapshot
-- ═══════════════════════════════════════════════════════════════════════
--
-- SNAPSHOTS, NOT REFERENCES. `credit_limit_at_issue` stores the limit's
-- VALUE, never a pointer to `clients.credit_limit` — the entire point is
-- that it survives the limit being changed afterwards. Anyone tempted to
-- "normalise" these into a join has removed the reason they exist.

ALTER TABLE "invoices"
  ADD COLUMN "credit_limit_at_issue" DECIMAL(18,2),
  ADD COLUMN "outstanding_after_issue" DECIMAL(18,2),
  ADD COLUMN "credit_limit_overage" DECIMAL(18,2);

-- ═══════════════════════════════════════════════════════════════════════
-- 2. All three together, or none — and why that is the load-bearing part
-- ═══════════════════════════════════════════════════════════════════════
--
-- NULL in all three means NO LIMIT WAS AGREED when this invoice was raised.
-- A limit that applied and was NOT breached stores its value with an
-- overage of 0.00.
--
-- Those two states must stay distinguishable, for the same reason
-- `clients.credit_limit` is nullable rather than defaulted to zero: "no
-- limit was ever agreed" and "a limit applied and was respected" are
-- different facts, and collapsing them destroys the ability to say which
-- invoices were ever SUBJECT to a limit at all. A half-populated row would
-- collapse them, so the constraint forbids one.

ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_credit_limit_snapshot_complete"
  CHECK (
    (
      "credit_limit_at_issue" IS NULL
      AND "outstanding_after_issue" IS NULL
      AND "credit_limit_overage" IS NULL
    )
    OR (
      "credit_limit_at_issue" IS NOT NULL
      AND "outstanding_after_issue" IS NOT NULL
      AND "credit_limit_overage" IS NOT NULL
    )
  );

-- The limit mirrors `clients_credit_limit_non_negative`: zero is a real
-- limit ("cash only"), negative has no reading.
--
-- The overage is `GREATEST(0, outstanding_after - limit)`, so it is zero
-- when the limit was respected and never negative — an invoice comfortably
-- inside its limit has an overage of nothing, not of "minus the headroom".
ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_credit_limit_snapshot_non_negative"
  CHECK (
    ("credit_limit_at_issue" IS NULL OR "credit_limit_at_issue" >= 0)
    AND ("credit_limit_overage" IS NULL OR "credit_limit_overage" >= 0)
  );

-- No backfill. Every invoice raised before this migration was raised when
-- no limit could be recorded, so NULL — "no limit was agreed" — is not a
-- gap in the data, it is the accurate reading of it.
