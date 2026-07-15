# N-FOS Database ER Diagram — Phase 1A Core Ledger Foundation

**Status:** Generated directly from `apps/api/prisma/schema.prisma` (Step 1, not yet migrated —
see that file's header for status). Update this diagram in the same commit as any schema change,
same discipline as the Design System staying in sync with the component library.

**Scope:** the 9 tables that exist as of Phase 1A. Founder auth fields (Founder Login feature),
Clients/Projects/Categories/Tags (Phase 2), and everything else in later phases are not here yet
— this diagram grows with the schema, not ahead of it.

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
        string name UK "exactly 2 rows, ever"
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
        note "unique on (period_start, period_end)"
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

(Full logic: `apps/api/prisma/triggers.sql`. Numbering: Development Specification §"Trigger
Numbering" — deliberately different from Architecture's own §7.2/§31 prose numbering for
Triggers 1-3; Triggers 5-6 have no Architecture-numbered counterpart at all.)

| Trigger                             | Fires on                                                                | Reads                                                                                                                                               |
| ----------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1 — Journal Balance**             | `JOURNAL_ENTRY` insert (deferred)                                       | `SUM(debit)`/`SUM(credit)` across all `JOURNAL_LINE` rows for that entry                                                                            |
| **2 — Equity Change Rule**          | `JOURNAL_LINE` insert                                                   | `ACCOUNT.type`, parent `JOURNAL_ENTRY.entry_type`                                                                                                   |
| **3 — Two-Check Rule**              | `JOURNAL_LINE` insert                                                   | `MONEY_ACCOUNT` running balance; `ACCOUNT.equity_subtype`/`founder_id`; for Capital Return, the sibling Profit Share `ACCOUNT` for the same founder |
| **4 — Atomic Reversal**             | `JOURNAL_ENTRY` insert (deferred)                                       | `reversal_of_entry_id` → `source_entry_id` chain across `JOURNAL_ENTRY`                                                                             |
| **5 — Immutability**                | `JOURNAL_ENTRY`/`JOURNAL_LINE` UPDATE or DELETE (before, unconditional) | Nothing — always rejects, no data read needed                                                                                                       |
| **6 — Reference Number Assignment** | `JOURNAL_ENTRY` insert (before)                                         | `REFERENCE_NUMBER_COUNTER` row for the current UTC year (locked/incremented transactionally)                                                        |

## Why No Stored Balance Column

Neither `MONEY_ACCOUNT` nor `ACCOUNT` (equity accounts) stores a `balance` field. Every balance
is `SUM(debit) - SUM(credit)` (assets) or `SUM(credit) - SUM(debit)` (equity/liability/revenue)
computed live from `JOURNAL_LINE` — matching Architecture §1's "every taka has exactly one
financial truth." A cached balance column would be a second source of truth that could drift; at
Phase 1A's data volume this costs nothing in practice (see Architecture's own performance
findings, §Audit F30) and removes an entire category of cache-consistency bug before it can
exist.
