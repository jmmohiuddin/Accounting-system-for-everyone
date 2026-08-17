# N-FOS Database ER Diagram — Core Ledger Foundation

**Status (2026-08-17): applied and live.** The schema in `apps/api/prisma/schema.prisma` defines
**35 models**, delivered by **17 migrations, all applied and none rolled back** (confirmed by
direct query of `_prisma_migrations` on 2026-08-17; `public` holds 36 tables — the 35 models plus
Prisma's own migration table). Update this diagram in the same commit as any schema change, same
discipline as the Design System staying in sync with the component library.

> **Correction note — 2026-08-17 (roadmap item 0.10, audit finding AUD-71).** This file's header
> read _"Step 1, not yet migrated"_ and its scope line read _"the 9 tables that exist as of Phase
> 1A"_ — describing a pre-migration, 9-table schema against a database that has been migrated since
> 2026-07-17 and has carried 35 models for weeks. Both are corrected above. The **diagram itself is
> deliberately left scoped to the core ledger** and re-labelled as such rather than expanded to all
> 35 models: those nine entities are the ones the integrity triggers and every invariant in
> `FINANCIAL-VERIFICATION.md` actually operate on, and a thirty-five-entity mermaid graph would be
> less readable and no more true. The [26 models outside this diagram](#models-outside-this-diagram)
> are instead enumerated below with their owning migration, so the omission is explicit and
> auditable rather than silent — which is the failure this correction is fixing.
>
> Corrected in the same pass: the trigger table (6 rows → **10 numbered triggers / 11 `pg_trigger`
> objects**, all verified enabled live), the `ACCOUNT` entity (8 new semantic-role columns), the
> `FOUNDER` "exactly 2 rows, ever" annotation, and the note that trigger bodies live in the applied
> migrations rather than in `prisma/triggers.sql`.
>
> **Counts in this document are timestamped, not permanent.** They were taken on 2026-08-17 between
> 05:42 and 06:10 UTC, while integrity work was actively landing in this repository — a ninth ledger
> check (INV-14), a tenth trigger (fiscal period lock, P0009) and a seventeenth migration all
> arrived during that window. Re-derive from `pg_trigger`, `_prisma_migrations` and
> `runLedgerVerification`'s own array before relying on a number here. That instruction is itself
> part of the fix: the drift these corrections repair happened because counts were copied forward
> rather than re-derived.

**Scope of the diagram below:** the **9 core-ledger entities** — the double-entry engine and its
supporting tables. Everything built after Phase 1A (reconciliation, client/vendor due, assets,
subscriptions, budgets, documents, tags, audit chain) is listed in
[Models outside this diagram](#models-outside-this-diagram) rather than drawn.

**Conventions (Development Specification § Implementation Rules, 2026-07-16):** every `uuid`
field below is a genuine Postgres `UUID` column, generated in application code
(`generateId()`, UUIDv7) — never a Prisma-side default. Every `datetime` is `TIMESTAMPTZ`
(true UTC storage); `date` fields have no time/timezone component. `decimal` fields are exact
(`NUMERIC(18,2)`), never float; monetary values inside `POLICY.value` (JSONB) are decimal-string
literals for the same reason.

---

## Diagram

```mermaid
erDiagram
    FOUNDER ||--o{ ACCOUNT           : "owns (per-founder equity accounts)"
    FOUNDER ||--o{ JOURNAL_ENTRY     : "creates (created_by_founder_id)"
    FOUNDER ||--o{ JOURNAL_LINE      : "tagged on (dimension)"

    ACCOUNT ||--o{ JOURNAL_LINE      : "posted to"
    MONEY_ACCOUNT ||--o{ JOURNAL_LINE : "touches"

    JOURNAL_ENTRY ||--o{ JOURNAL_LINE : "contains"
    JOURNAL_ENTRY ||--o| JOURNAL_ENTRY : "reverses (self, reversal_of_entry_id)"
    JOURNAL_ENTRY ||--o| JOURNAL_ENTRY : "triggered allocation (self, source_entry_id)"

    FOUNDER {
        uuid id PK
        string name UK "2 rows today; no longer 2 by construction -- see note below"
        string password_hash "Argon2id (Phase 1C)"
        string mfa_secret_encrypted "AES-256-GCM, SEC-02 (Phase 1C)"
        boolean mfa_enabled
        datetime created_at
        datetime updated_at
    }

    ACCOUNT {
        uuid id PK
        string code UK "e.g. 1100, 3100, 4100 -- not a UUID"
        string name
        enum type "ASSET|LIABILITY|EQUITY|REVENUE|EXPENSE|OTHER"
        enum equity_subtype "CAPITAL|PROFIT_SHARE, null for non-founder accounts"
        uuid founder_id FK "set only for 31xx/32xx accounts"
        enum system_role "AccountRole (42 values) -- semantic identity; code is now a label, not an identifier"
        enum liquidity_class "CURRENT|NON_CURRENT"
        enum income_statement_class "OPERATING|NON_OPERATING"
        enum cash_flow_class "OPERATING|INVESTING|FINANCING"
        uuid parent_account_id FK "self -- account hierarchy"
        boolean is_contra
        uuid contra_of_account_id FK "self -- the account this one offsets"
        boolean is_system "true for role-bound accounts (FR-10, FR-12)"
        datetime archived_at
        datetime created_at
    }

    MONEY_ACCOUNT {
        uuid id PK
        enum type "BANK|WALLET|CASH"
        string name "founder-provided, e.g. real bank name"
        datetime archived_at
        datetime created_at
        note "no balance column -- always computed live from journal_lines"
    }

    FISCAL_PERIOD {
        uuid id PK
        date period_start
        date period_end
        enum status "OPEN|LOCKED"
        datetime locked_at
        datetime created_at
        note "unique on (period_start, period_end); status enforced by Trigger 10 since 2026-08-17"
    }

    POLICY {
        string key PK "business key, e.g. reserve_enabled -- not a UUID"
        json value "monetary values are decimal-string literals, never numbers"
        datetime updated_at
    }

    REFERENCE_NUMBER_COUNTER {
        int year PK "not a UUID -- one row per calendar year of posting"
        int last_sequence "incremented transactionally by Trigger 6"
    }

    JOURNAL_ENTRY {
        uuid id PK
        string reference_number UK "JE-2026-000001 -- assigned by Trigger 6, human-facing"
        enum entry_type "REVENUE|EXPENSE|CAPITAL_CONTRIBUTION|CAPITAL_RETURN|PROFIT_ALLOCATION|LOSS_ALLOCATION|PROFIT_WITHDRAWAL|FORMAL_EQUITY_ADJUSTMENT|TRANSFER|ASSET_CONVERSION|FOUNDER_LOAN|FOUNDER_LOAN_REPAYMENT|OPENING_BALANCE|REVERSAL"
        date entry_date "business-effective date"
        datetime server_created_at "server-assigned, never client (AT-07)"
        uuid created_by_founder_id FK
        string reason "mandatory in service layer for FORMAL_EQUITY_ADJUSTMENT"
        uuid reversal_of_entry_id FK "self, unique -- an entry reversed at most once"
        uuid source_entry_id FK "self, unique -- set on allocation entries, points to the revenue/expense that triggered them"
    }

    JOURNAL_LINE {
        uuid id PK
        uuid journal_entry_id FK
        uuid account_id FK
        decimal debit "18,2 -- exact, never float"
        decimal credit "18,2 -- exact, never float"
        uuid money_account_id FK "set when this line touches a Money Location"
        uuid founder_id FK "set on founder-equity lines"
        datetime created_at
    }

    HEALTH_CHECK {
        uuid id PK
        string status
        datetime checked_at
        note "infrastructure-phase only, unrelated to the ledger"
    }
```

`REFERENCE_NUMBER_COUNTER` and `POLICY` have no relationships drawn — both are standalone
support tables (a transactional counter and a key/value store), not part of the ledger's
entity graph.

---

## Models Outside This Diagram

The 26 models built after Phase 1A, by the migration that introduced them. This list is the
diagram's honest boundary — none of these are drawn above, and this table exists so that is a
stated scope decision rather than an omission.

| Migration                                        | Models                                                                                                                                                                                                       |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `20260717234517_phase_1c_founder_auth`           | `RefreshToken` (plus the auth columns now shown on `FOUNDER`)                                                                                                                                                |
| `20260719225149_phase2_tags`                     | `Tag`, `EntityTag`                                                                                                                                                                                           |
| `20260720043317_mfa_totp`                        | — (columns on `FOUNDER` only)                                                                                                                                                                                |
| `20260720124815_audit_trail_hash_chain`          | `AuditEvent`                                                                                                                                                                                                 |
| `20260721120000_bank_reconciliation_engine`      | `StatementImport`, `StatementLine`, `ReconciliationMatch`, `ReconciliationReport`                                                                                                                            |
| `20260723020303_client_due_engine`               | `Client`, `Invoice`, `InvoiceLine`, `Receipt`, `InvoiceNumberCounter`                                                                                                                                        |
| `20260723042248_vendor_due_engine`               | `Vendor`, `Bill`, `BillLine`, `Payment`, `BillNumberCounter`                                                                                                                                                 |
| `20260727174242_asset_register`                  | `Asset`                                                                                                                                                                                                      |
| `20260730024130_subscriptions_register`          | `RecurringItem`, `RecurringItemRenewal`                                                                                                                                                                      |
| `20260809164951_client_management_business_ops`  | `Deal`, `OfficeExpense`                                                                                                                                                                                      |
| `20260809190816_budgets`                         | `Budget`                                                                                                                                                                                                     |
| `20260810141419_documents_vault`                 | `Document`                                                                                                                                                                                                   |
| `20260812065340_add_money_deposit`               | `MoneyDeposit`                                                                                                                                                                                               |
| `20260817051354_add_journal_performance_indexes` | — (indexes only: `journal_entries(entry_date)`, `journal_entries(entry_type)`, `journal_lines(journal_entry_id)`; all three confirmed present in `pg_indexes` 2026-08-17, with hand-written rollback proven) |
| `20260817052708_semantic_account_roles`          | — (columns on `ACCOUNT` only; see below)                                                                                                                                                                     |

`HealthCheck` predates Phase 1A and is drawn above only because it was in the original diagram; it
remains unrelated to the ledger.

---

## Semantic Account Roles (added 2026-08-17)

`ACCOUNT.system_role` is the change with the widest blast radius since Phase 1A, so it is worth
stating plainly: **an account's `code` is now a human-facing label, not an identifier the code
depends on.** Engines resolve accounts through `AccountResolver`
(`apps/api/src/services/account-resolver/`) by semantic role, which is what closes audit finding
AUD-27 (hard-coded account codes scattered through services). The chart can be renumbered and
renamed without breaking anything — asserted directly by
`test/services/account-resolver/account-resolver.service.test.ts` ("survives the chart being
renamed and renumbered — the whole point", TR-COA-01).

Two partial unique indexes enforce the binding, and the split between them is the load-bearing
detail:

- `accounts_system_role_business_wide_key` — unique on `(system_role)` where `founder_id IS NULL`:
  exactly one account per business-wide role.
- `accounts_system_role_per_owner_key` — unique on `(system_role, founder_id)` where
  `founder_id IS NOT NULL`: exactly one account per role **per owner**.

The second index is why `FOUNDER`'s annotation above no longer says "exactly 2 rows, ever". An
`OWNER_CAPITAL` account for a third owner is now representable — the schema no longer forbids it.

**Stated precisely, because this is easy to overclaim:** the _schema_ constraint is gone; the
_system_ is not yet a three-owner system. `runLedgerVerification`'s `founder-equity-consistent`
check still asserts `founders.length !== 2` is a failure
(`apps/api/src/verification/ledger-verification.ts:295`, per Architecture SEC-01), and no test adds
a third founder — `account-resolver.service.test.ts` proves per-owner resolution (TR-COA-03) for
the two founders that exist. Treat the third-owner path as **unblocked but unverified** until a
test posts one.

As of 2026-08-17 the live database has 38 accounts, 24 of which carry a `system_role`, across 23
distinct roles (`OWNER_CAPITAL` is deliberately bound to two accounts, one per founder). Several
accounts are left unbound on purpose — 2400 Corporate Tax Provision, 3110/3210 Founder Profit
Share, and the revenue _categories_ 4200/4300/4400 — each with its reasoning written into the
migration itself rather than into this file, so the reasoning cannot drift away from the SQL.

---

## Reading the Two Self-Relations on `JOURNAL_ENTRY`

These are the two links the integrity triggers depend on, and they're easy to misread on first
glance — worth spelling out:

1. **Reversal pair** (`reversal_of_entry_id`): a `REVERSAL`-type entry points at the entry it
   undoes. Enforced by BR-02 (immutability — corrections are reversals, never edits — and now
   also physically enforced by **Trigger 5**, which blocks UPDATE/DELETE outright).
2. **Allocation-sweep pair** (`source_entry_id`): a `PROFIT_ALLOCATION`/`LOSS_ALLOCATION` entry
   points back at the `REVENUE`/`EXPENSE` entry that triggered it (Architecture §7.3's
   continuous, per-transaction sweep). **Trigger 4 (Atomic Reversal)** walks this link: reversing
   a `REVENUE`/`EXPENSE` entry that has a linked allocation requires, in the same transaction,
   also reversing that allocation entry.

Both are nullable, unique, self-referencing foreign keys on the same table — deliberately kept
as two separate columns rather than one generic "related entry" link, so each relationship's
meaning is unambiguous from the schema alone.

## Where Each Trigger Reads From This Diagram

**Corrected 2026-08-17 on two points.** First, the source: the deployed trigger bodies live in the
**applied migrations** under `apps/api/prisma/migrations/`, **not** in `apps/api/prisma/triggers.sql`.
That file is retained as the original staged source and is no longer authoritative — read the
migrations. Second, the count: there are now **10 numbered triggers occupying 11 `pg_trigger`
objects** (Trigger 5 is two objects, one per immutable table), not 6.

All eleven were verified **present and enabled** (`tgenabled = 'O'`) by direct `pg_trigger` query on
2026-08-17, closing the open question of whether the staged SQL had ever been applied (audit
finding AUD-02 / TR-DB-02, roadmap item 0.1). `tgdeferrable` and `tginitdeferred` are true on
`trg_1_journal_balance` and `trg_4_atomic_reversal` and false on the other eight — matching the
"deferred" annotations below exactly. Each trigger raises its own PostgreSQL `ERRCODE`
(P0001-P0009), which is what `apps/api/src/errors/LedgerErrors.ts` maps on; Triggers 6, 8 and 9
never raise, since number assignment always succeeds by construction.

(Numbering: Development Specification §"Trigger Numbering" — deliberately different from
Architecture's own §7.2/§31 prose numbering for Triggers 1-3; Triggers 5-6 have no
Architecture-numbered counterpart at all.)

| Trigger                             | Fires on                                                                   | Reads                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1 — Journal Balance**             | `JOURNAL_ENTRY` insert (deferred)                                          | `SUM(debit)`/`SUM(credit)` across all `JOURNAL_LINE` rows for that entry                                                                                                                                                                                                                                                               |
| **2 — Equity Change Rule**          | `JOURNAL_LINE` insert                                                      | `ACCOUNT.type`, parent `JOURNAL_ENTRY.entry_type`                                                                                                                                                                                                                                                                                      |
| **3 — Two-Check Rule**              | `JOURNAL_LINE` insert                                                      | `MONEY_ACCOUNT` running balance; `ACCOUNT.equity_subtype`/`founder_id`; for Capital Return, the sibling Profit Share `ACCOUNT` for the same founder                                                                                                                                                                                    |
| **4 — Atomic Reversal**             | `JOURNAL_ENTRY` insert (deferred)                                          | `reversal_of_entry_id` → `source_entry_id` chain across `JOURNAL_ENTRY`                                                                                                                                                                                                                                                                |
| **5 — Immutability**                | `JOURNAL_ENTRY`/`JOURNAL_LINE` UPDATE or DELETE (before, unconditional)    | Nothing — always rejects, no data read needed                                                                                                                                                                                                                                                                                          |
| **6 — Reference Number Assignment** | `JOURNAL_ENTRY` insert (before)                                            | `REFERENCE_NUMBER_COUNTER` row for the current UTC year (locked/incremented transactionally)                                                                                                                                                                                                                                           |
| **7 — Audit Event Immutability**    | `AUDIT_EVENT` UPDATE or DELETE (before, unconditional) — _not drawn above_ | Nothing — always rejects (AT-02, ERRCODE P0008). Added by `20260720124815_audit_trail_hash_chain`                                                                                                                                                                                                                                      |
| **8 — Invoice Number Assignment**   | `INVOICE` insert (before) — _not drawn above_                              | `INVOICE_NUMBER_COUNTER`; same pattern as Trigger 6. Added by `20260723020303_client_due_engine`                                                                                                                                                                                                                                       |
| **9 — Bill Number Assignment**      | `BILL` insert (before) — _not drawn above_                                 | `BILL_NUMBER_COUNTER`; same pattern as Trigger 6. Added by `20260723042248_vendor_due_engine`                                                                                                                                                                                                                                          |
| **10 — Fiscal Period Lock**         | `JOURNAL_ENTRY` insert                                                     | `FISCAL_PERIOD` covering the entry's `entry_date` — rejects a write into a `CLOSED`/`LOCKED` period (PL-01/PL-02, ERRCODE P0009). Added by `20260817060000_fiscal_period_lock_enforcement`. This is what finally makes `FISCAL_PERIOD.status` load-bearing: the table has sat in this diagram since Phase 1A with nothing enforcing it |

### The deferred triggers need help from the application layer

Triggers 1 and 4 being `DEFERRABLE INITIALLY DEFERRED` is correct — an entry is only balanced once
all its lines exist, and a reversal pair can only be judged once both halves land. But a deferred
constraint trigger fires at `COMMIT`, and **Prisma does not throw when a trigger rejects at
`COMMIT`**: it logs "transaction failed to commit" and `$transaction` resolves normally, telling
the caller a write succeeded when nothing was written. Verified empirically 2026-08-17 and fixed:
every Unit of Work now runs `SET CONSTRAINTS ALL IMMEDIATE` inside the transaction via
`apps/api/src/repositories/shared/serializable-write.ts` (then restores DEFERRED, because the
setting is transaction-scoped and `reverse()` depends on it). Anyone reading the "deferred"
annotations above should read that file's header comment too — on its own, the deferral was
silently unenforced through the ORM.

## Why No Stored Balance Column

Neither `MONEY_ACCOUNT` nor `ACCOUNT` (equity accounts) stores a `balance` field. Every balance
is `SUM(debit) - SUM(credit)` (assets) or `SUM(credit) - SUM(debit)` (equity/liability/revenue)
computed live from `JOURNAL_LINE` — matching Architecture §1's "every taka has exactly one
financial truth." A cached balance column would be a second source of truth that could drift; at
Phase 1A's data volume this costs nothing in practice (see Architecture's own performance
findings, §Audit F30) and removes an entire category of cache-consistency bug before it can
exist.

**Still true, with one caveat added 2026-08-17.** Computing every balance live means the journal
tables are read constantly, and three indexes that pattern needs were missing until
`20260817051354_add_journal_performance_indexes` added them: `journal_entries(entry_date)`,
`journal_entries(entry_type)`, and `journal_lines(journal_entry_id)`. The last is the one that
mattered most — every balance computation joins lines to their entry. The decision not to cache
balances is unchanged and correct; the indexes are what make it hold as data volume grows.

---

**Last Updated:** 2026-08-17
