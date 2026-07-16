# NIMIKH FOS — HANDOVER

**If you are a new developer or a new AI agent picking this project up: read this file first,
in full, before touching any code.**

---

## Read Order

```
1. HANDOVER.md            (this file — orientation)
2. PROJECT-STATUS.md       (exact current state, blockers, next task)
3. PROJECT-ROADMAP.md      (where this fits in the 6-phase plan)
4. NIMIKH-FOS-ARCHITECTURE.md          (repo root — LOCKED, the "what" and "why")
5. NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md  (repo root — the "how", evolves per phase)
6. docs/DESIGN-SYSTEM.md   (if touching any UI)
7. docs/FINANCIAL-VERIFICATION.md  (if touching the ledger/triggers)
8. DECISIONS.md            (whenever something looks like an odd choice — check here before
                             "fixing" it)
9. KNOWN-ISSUES.md          (what's already known-broken or deliberately deferred)
10. CHANGELOG.md            (recent history, for context on why files look the way they do)
→ Continue development from PROJECT-STATUS.md's "Next Task"
```

Do not skip to step 10. Every step before it exists specifically because this project has grown
too large for any single session (human or AI) to hold in working memory.

---

## Project Overview

**Nimikh Founder Financial Operating System (N-FOS)** — a private, founders-only financial
system. Exactly two user accounts, ever: Abul Bashar Maruf and Mohiuddin R (Nimikh, a tech
agency). No employees, no clients, no public users will ever touch this system.

Design philosophy: enterprise-grade correctness underneath (double-entry, immutable, trigger-
enforced), consumer-grade simplicity on top (a founder never sees "debit"/"credit," only "My
Capital," "My Profit," "What I Actually Own").

**V1 scope:** single-entity, single-currency (BDT), Bangladesh-only. Everything international
(multi-entity, FX, USD payroll, global compliance) is explicitly deferred to a Future Version —
see Architecture §30. Do not reintroduce that scope into current work without the founder
re-opening it.

## Architecture (summary only — read the real document)

`NIMIKH-FOS-ARCHITECTURE.md` is **LOCKED at v4.0**. It went through an independent audit (7
Critical + 6 High findings, all folded in) before locking, and is self-certified against 4
correctness checks. It will never be edited again for V1 — any future capability expansion is a
new major version (V2, V3), never an edit to this file.

The five things that matter most if you remember nothing else:

1. **The Equity Change Rule** — founder equity moves only via 5 specific triggers (Capital
   Contribution/Return, Profit/Loss Allocation, Formal Equity Adjustment). Never from a transfer
   or asset conversion. Enforced at the DB trigger level, not application convention.
2. **The Two-Check Rule** — every outflow needs both equity sufficiency AND actual cash
   sufficiency at the specific money location. Neither check alone is enough.
3. **Journal is immutable** — no UPDATE, no DELETE, ever. Corrections are reversal entries only.
4. **Single shared PostgreSQL instance** — both founders are remote clients of one server. Never
   build a sync/multi-copy architecture; it would silently break the concurrency guarantees.
5. **No stored balance columns** — every balance is computed live from the journal. One financial
   truth, no cache-drift risk.

## Current Status (summary — full detail in PROJECT-STATUS.md)

Phase 1A's schema/triggers/verification framework, and now the Core Financial Engine (Journal
Posting, Balance, Equity, Transaction, Reference Number services) are all built, typechecked, and
unit-tested — but **none of it has ever touched a live database** — blocked on Docker Desktop not
being confirmed reachable. This is now a human-in-the-loop hand-off: the founder runs
Docker/Postgres-dependent commands locally, the agent reads the resulting files/output directly
(shared filesystem) and continues. No Service Layer wiring into API endpoints, no API, no UI
business logic exists yet — those are next, gated on live verification of what's built so far.

## Completed Work

Architecture, Audit, Development Specification, Branding, Design System + component library,
infrastructure scaffolding, all governance/process rules (11-step pipeline, Migration Review
Rule, Rollback Test Requirement, Seed Verification Requirement, Per-Trigger Test Suite Rule),
Phase 1A Step 1 (DB schema + 6 triggers), the Financial Verification Framework, and the Core
Financial Engine (5 services, unit-tested, unverified live). Full detail and exact status:
PROJECT-STATUS.md.

## Remaining Work

Live-database verification of everything built so far (Phase 1A Step 2-3), then wiring the Core
Financial Engine into API endpoints (Founder/Money Account/Chart of Accounts/Journal
Query/Timeline/Financial Calculation/Report services), then API/WebSocket/UI, through Phase 6.
See PROJECT-ROADMAP.md for the full phase breakdown and dependency chain.

## Important Rules (do not violate these without founder approval)

- **The Architecture is locked.** Do not redesign it. If something looks wrong, it almost
  certainly follows a rule you haven't read yet — check DECISIONS.md before changing anything
  that looks like an odd choice.
- **The 11-step pipeline is mandatory and strictly ordered.** Never build UI before the database
  layer underneath it exists and is verified.
- **No migration is ever blind-applied.** Generated -> Reviewed -> Approved (by the founder) ->
  Applied.
- **Every trigger gets its own dedicated test file.** Never verify two triggers in one file.
- **No placeholder assets, ever.** Not a logo, not an icon, not a "TODO: replace this" image.
- **No screen is hand-built.** Every UI screen is assembled from the shared component library
  (`apps/web/src/components/ui/`), documented in `docs/DESIGN-SYSTEM.md`.
- **No new scope during an in-flight phase.** Anything that comes up mid-phase that isn't already
  specified goes into the V2 roadmap (Architecture §30), not the current build.
- **All business logic lives in `apps/api`.** The web app (and future Android app) are thin
  clients over one versioned API.
- **Update PROJECT-STATUS.md after every completed task.** This file (and the rest of
  `docs/governance/`) only stays useful if it's kept current — it is not a one-time artifact.

## Development Workflow

1. Check PROJECT-STATUS.md for the current blocker and next task before starting anything.
2. Follow the 11-step pipeline for any new feature, in order.
3. For any migration: Migration Review Rule (generated, reviewed, approved by founder, applied).
4. Run the full test suite (`npm test` from repo root) and typecheck (`npm run typecheck`) before
   considering any step done.
5. Update the relevant governance file(s) — PROJECT-STATUS.md always; CHANGELOG.md on every
   meaningful commit; DECISIONS.md on any non-obvious choice; KNOWN-ISSUES.md on anything found
   broken or deliberately deferred.
6. Commit with Conventional Commits format (enforced by commitlint).

## Current Blockers

**Docker Desktop is not installed.** This blocks essentially all forward progress past
documentation/schema-design work — see PROJECT-STATUS.md for exactly what's waiting on it and
what to do the moment it's resolved.

---

**This file, and the rest of `docs/governance/`, summarize the primary documentation — they do
not replace it.** When in doubt, the Architecture and Development Specification are the actual
source of truth for _what to build_; this folder is the source of truth for _where things stand_.

**Last Updated:** 2026-07-16
