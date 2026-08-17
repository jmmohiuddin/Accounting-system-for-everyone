# Document 2 — Product Requirements Document

**Product:** Nimikh Books (working name)
**Evolving from:** N-FOS — Nimikh Founder Financial Operating System
**Domain source:** Document 1 — Accounting Syllabus & Domain Map
**Implementation reality:** Document 5 — Codebase Audit
**Status:** v1.0 — the product contract
**Date:** 2026-08-17

> **How to use this document.** The PRD is the product contract. Where it conflicts with the domain map (Document 1), the domain map wins on accounting substance and the PRD wins on product behaviour. Where it conflicts with the codebase (Document 5), the PRD wins and the codebase changes — but the conflict must be named in Document 6's gap analysis, never resolved silently. The locked N-FOS architecture document is superseded for the generalized product; that supersession is itself a decision recorded in §11.6.

---

## 1. Executive summary

Small business owners do not avoid bookkeeping because they are lazy. They avoid it because every tool built for them was designed by accountants, and the first screen asks a question they cannot answer: _which account should this be debited to?_

Nimikh Books answers a different question. It asks **"What happened?"** — and then does the accounting.

The product is a double-entry accounting system whose engine is uncompromising and whose surface is a workflow. A user records that they bought stock, paid a supplier, or got paid by a customer. The system produces balanced journal entries, maintains a general ledger, values inventory, depreciates assets, posts adjustments, closes periods, and produces a Balance Sheet, Income Statement, Statement of Retained Earnings, Cash Flow Statement and a full ratio set — none of which the user had to understand to earn.

For the accountant who eventually reviews those books, everything is there: the journal, the ledger, T-accounts, the trial balance, the adjusting entries, the audit trail. The same data, presented for a different reader.

We are building on a real foundation. N-FOS already has an immutable trigger-enforced ledger, live-derived balances, a hash-chained audit trail, an independent verification engine, 1,004 tests and a plain-language action model that is roughly 60% of what Simple Mode needs. What it does not have is accrual accounting, three of the four primary financial statements, inventory, depreciation, period close, ratios, or the ability to serve more than one business. This document specifies the product that N-FOS becomes.

---

## 2. Product vision

**In three years:** a small business owner in Dhaka who has never taken an accounting class runs their books with the same confidence a trained bookkeeper would — because the software carries the expertise, not them. Their accountant opens the year-end pack and finds nothing to fix.

**The measure:** a user should be able to keep a full set of correct, GAAP-shaped books without ever learning what a debit is — and should be able to learn what a debit is, from inside the product, on the day they become curious.

---

## 3. Product philosophy

> **Accounting should feel like following a well-designed workflow, not like studying accounting.**

Six principles follow from that, and every product decision in this document traces to one of them.

**P1 — Describe the event, not the entry.** The user's mental model is _"I bought inventory from Rahim on credit."_ The system's model is a balanced journal entry. Translation is the software's job. A user should never be asked to choose a side of an entry, balance a transaction, or select an account by number.

**P2 — Correctness is not negotiable, and it is not the user's burden.** Simplicity is achieved by moving complexity into the engine, never by omitting it. A simplified interface over an approximate ledger is worse than no product. Every simplification must be provably lossless: the accountant-facing view must always be complete and correct.

**P3 — Two readers, one truth.** The business owner and the accountant look at the same ledger through different lenses. Simple Business Mode and Accounting Mode are **presentations of identical data**, never separate books, never separate features. A figure shown in one must be reachable in the other.

**P4 — Explain at the moment of relevance.** Accounting concepts are taught where they bite, not in a manual. When a user first records a sale on credit, that is when we explain — in two sentences — why the money is not in the bank yet and where it went. The source book's cadence: define, one small concrete case, one-line takeaway, move on.

**P5 — Show the consequence.** Every action ends with a plain-language statement of what changed: _"You paid ৳4,500 from Bank. Your bank balance is now ৳81,300, and Rent Expense for this month is ৳4,500."_ This is the single largest gap in the current implementation and it is not optional. An action whose consequence is invisible teaches nothing and builds no trust.

**P6 — Nothing is destroyed and everything is traceable.** Entries are never edited or deleted; corrections are reversals. Every figure on every report drills through to the entries behind it. Every action is in the audit trail. This is inherited from N-FOS and it is correct.

---

## 4. Problem statement

### 4.1 The core problem

Existing small-business accounting software falls into two failure modes:

**Too technical.** The tool exposes the accounting model directly — chart of accounts, journal entries, debits and credits, adjusting entries — and expects the owner to learn it. Most do not. They either give up, or they use it wrongly and produce books their accountant has to rebuild from scratch at year end.

**Too simple.** The tool hides accounting by not doing it. Spreadsheets and cash-tracking apps record money in and money out. They cannot produce a Balance Sheet, cannot value inventory, cannot depreciate an asset, cannot tell the owner whether they are profitable. The books do not exist; only a cash log does.

The gap between these is where every small business lives. They need real accounting and they cannot supply the expertise to operate it.

### 4.2 The specific consequences

- **The owner cannot answer basic questions.** Am I profitable? How much do I actually own? Who owes me money and how old is it? Can I pay next month's bills? These require a Balance Sheet, an Income Statement, an aging report and a cash forecast — none of which a cash log can produce.
- **Profit and cash are confused.** The single most damaging misunderstanding in small business. An owner with ৳300,000 in the bank believes they made ৳300,000. Some of it is a customer advance they have not earned. Some of it is a loan. Some of their real profit is sitting in unsold stock. The book's own framing — money moved versus economic activity occurred — is the concept, and no simple tool teaches it.
- **Inventory is invisible.** A retailer who does not compute COGS does not know their gross margin, which means they do not know whether their prices work.
- **Year end is a crisis.** Records are reconstructed from bank statements and memory. The accountant charges for the reconstruction, and the resulting numbers are approximate.
- **Assets are mishandled.** Equipment is expensed on the day it is bought, making that month look catastrophic and every subsequent month look better than it is.

### 4.3 Why now, and why us

We already have a correct, tested double-entry engine with trigger-level integrity — the hard, unglamorous part that most products get wrong and that takes a year to build properly. The remaining work is accounting breadth and interface design, both of which are additive to a foundation that already holds.

---

## 5. Target users

**Primary — the owner-operator.** 1–20 employees. Services, retail, or both. No accounting training. Currently using a notebook, a spreadsheet, or a cash app. Wants to know if the business is healthy and to stop dreading the accountant's call. Will not read a manual.

**Secondary — the bookkeeper.** Employed by or contracted to the business. Some training, often incomplete. Enters most transactions. Needs speed, bulk entry, and confidence they have not made a mistake.

**Secondary — the external accountant.** Trained. Reviews the books periodically and prepares statutory filings. Needs the journal, ledger, trial balance, adjusting entries, and a clean handoff pack. **Will judge the product on whether the books are correct**, and their judgement determines whether the owner keeps using it.

**Tertiary — the lender or investor.** Reads statements to make a decision. Needs standard-format statements they can trust.

### 5.1 Explicit non-users

Large enterprises with dedicated finance departments; businesses requiring consolidation across legal entities (deferred, not excluded); businesses whose primary need is payroll processing or tax filing rather than bookkeeping; personal finance users.

---

## 6. User personas

### Persona 1 — Rafiq, the retailer

Runs an electronics shop in Dhaka with two staff. Buys stock from three suppliers, some on credit. Sells for cash and by mobile wallet. Owns a delivery van and shop fittings.
**What he knows:** what he paid for things and what he sold them for. **What he does not know:** his gross margin, the value of his stock, whether he is profitable after the van.
**What he needs:** stock in and stock out, COGS computed for him, who he owes, what he owns.
**What breaks him:** anything asking him to pick an account or classify an expense from a list of forty.

### Persona 2 — Nusrat, the consultant

Solo, sometimes two contractors. Invoices five clients on 15-day terms. Some clients pay a quarterly retainer in advance. No inventory. One laptop.
**What she knows:** who owes her and roughly what she earned. **What she does not know:** her real monthly profit, because a quarterly advance makes one month look excellent and two look bad.
**What she needs:** invoicing, receivables aging, and the accrual view that makes her months comparable.
**What breaks her:** a tool that treats her prepaid retainer as revenue on the day it arrives.

### Persona 3 — Tanvir, the bookkeeper

Keeps books for four small businesses. Trained on the job. Enters 40–100 transactions a week per client.
**What he needs:** speed, keyboard entry, bulk import, a trial balance he can check, and a way to find and fix a mistake without breaking history.
**What breaks him:** a wizard that will not let him work fast, or a system that lets him post something wrong without warning.

### Persona 4 — Farhana, the external accountant

CA, reviews books quarterly and prepares statutory accounts for eleven clients.
**What she needs:** the journal, the general ledger, T-accounts, an adjusted trial balance, all four statements, supporting schedules for fixed assets and inventory, and one download containing all of it.
**What breaks her:** books she cannot trace, adjustments she cannot see, or a ledger that does not balance.

---

## 7. Jobs to be done

| #    | Job                                                          | Persona         | Success                                                               |
| ---- | ------------------------------------------------------------ | --------------- | --------------------------------------------------------------------- |
| J-01 | Record what happened today without thinking about accounting | Rafiq, Nusrat   | Under 30 seconds per transaction; no accounting decision required     |
| J-02 | Know whether I am actually making money                      | All owners      | Income Statement for any period, with gross profit separated from net |
| J-03 | Know what I own and what I owe                               | All owners      | Balance Sheet that ties out; net worth stated in plain language       |
| J-04 | Know who owes me and how late they are                       | Rafiq, Nusrat   | AR aging with drill-down and a statement I can send                   |
| J-05 | Know who I owe and when it is due                            | Rafiq           | AP aging with a payment calendar                                      |
| J-06 | Know what my stock is worth and what it cost me to sell      | Rafiq           | Stock valuation and COGS, with the method's effect visible            |
| J-07 | Handle equipment properly instead of guessing                | Rafiq, Nusrat   | Capitalize-or-expense guidance; depreciation posts automatically      |
| J-08 | Understand why profit and cash bank balance differ           | Nusrat          | Cash Flow Statement plus a cash-vs-accrual comparison                 |
| J-09 | Close a month and trust the numbers                          | Tanvir          | Guided close checklist; locked period; reproducible statements        |
| J-10 | Find and fix a mistake without breaking history              | Tanvir          | Reversal with reason; original and correction both visible            |
| J-11 | Hand clean books to my accountant                            | All             | One-click accountant pack                                             |
| J-12 | Judge the business's health, not just its balances           | Owners, lender  | Ratios with inputs traceable and limitations stated                   |
| J-13 | Learn accounting because I finally want to                   | Curious owners  | Progressive disclosure from Simple Mode into Accounting Mode          |
| J-14 | Prove nothing was tampered with                              | Farhana, owners | Immutable ledger, hash-chained audit trail, verification report       |

---

## 8. User pain points, and how the product answers each

| Pain                                                     | Answer                                                                                                                                 |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| "I don't know if this is a debit or a credit."           | You are never asked. §23 posting rules derive it.                                                                                      |
| "I don't know which account to use."                     | Actions map to categories in your language; the account is resolved by semantic role.                                                  |
| "My bank balance doesn't match my profit."               | The Cash Flow Statement and the cash-vs-accrual comparison explain the difference on one screen.                                       |
| "I bought a van and my P&L looks terrible this month."   | Capitalize-or-expense guidance at purchase; depreciation spreads the cost automatically.                                               |
| "I don't know what my stock is worth."                   | Perpetual valuation with live stock and live COGS, or a periodic count workflow.                                                       |
| "A customer paid me and I recorded it as income twice."  | Structurally impossible — a receipt against an invoice reduces the receivable and never creates revenue, and the confirmation says so. |
| "I don't know who owes me."                              | AR aging, customer statements, and an overdue figure on the dashboard.                                                                 |
| "Year-end is a nightmare."                               | Monthly close checklist; the accountant pack is a download, not a project.                                                             |
| "I'm scared of breaking something."                      | Nothing can be deleted; every correction is a reversal; every action is undoable in the accounting sense.                              |
| "The numbers are there but I don't know what they mean." | Every report and every ratio carries a plain-language reading with its limitation stated.                                              |

---

## 9. Product goals

| ID   | Goal                                                   | Measure                                                                                                             |
| ---- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| G-01 | A non-accountant can keep correct books unaided        | ≥90% of new users record their first ten transactions with zero accounting errors, verified by the integrity engine |
| G-02 | The books are correct enough for an accountant to sign | 100% of integrity invariants hold continuously; an external accountant review finds no structural error             |
| G-03 | Recording is fast                                      | Median under 30 seconds per common transaction; under 15 for a repeat                                               |
| G-04 | Full coverage of the domain source                     | 100% of Document 1's concepts have a shipped product surface by end of Phase 3                                      |
| G-05 | The product teaches                                    | ≥30% of active users open Accounting Mode within 90 days, voluntarily                                               |
| G-06 | Handoff is trivial                                     | An accountant can complete a quarterly review from the pack alone, without asking the owner for anything            |
| G-07 | It works for both business shapes                      | Service and retail businesses each complete a period close without hitting an unsupported case                      |
| G-08 | Trust survives scrutiny                                | Ledger verification passes on every tenant, continuously; any failure is alerted within one hour                    |

---

## 10. Non-goals

Explicitly out of scope. Each may be revisited; none is in the plan.

| #    | Non-goal                                                                   | Reason                                                                                     |
| ---- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| N-01 | Payroll processing                                                         | A distinct regulated domain. Payroll _expense_ is recorded; payroll is not run.            |
| N-02 | Statutory tax filing                                                       | The accounting engine stays jurisdiction-neutral. Tax is a separate pluggable module. §27. |
| N-03 | Point of sale                                                              | We integrate with a POS; we are not one.                                                   |
| N-04 | Banking or payment processing                                              | We reconcile against bank data; we do not move money.                                      |
| N-05 | Multi-entity consolidation                                                 | Deferred to a later version. One business per set of books.                                |
| N-06 | Manufacturing cost accounting (WIP, overhead absorption, standard costing) | Beyond the source's scope and beyond the target user.                                      |
| N-07 | Full IFRS/GAAP disclosure notes                                            | We produce statements, not audited financial reports with notes.                           |
| N-08 | Customer-facing portals                                                    | Deferred.                                                                                  |
| N-09 | Teaching accounting as a course                                            | The learning layer explains in context; it is not a curriculum.                            |
| N-10 | Being a spreadsheet                                                        | If a user wants free-form calculation, they should export.                                 |

---

## 11. Accounting domain model

### 11.1 Source of truth

Document 1 is the accounting domain model in full: **200 concepts** (AC-001…AC-191, including the lettered sub-identifiers AC-167a…AC-167i and AC-180a/AC-180b), the formula register `F-nn`, the complete business-action posting catalogue, and 18 invariants (INV-01…INV-18). This section states only what the PRD adds.

### 11.2 Basis of accounting — the central decision

**The general ledger is accrual-native. Cash basis is a derived reporting view, not a second set of books.**

This is the largest single change from the existing implementation, which books strictly on a cash basis (invoices and bills never post). Rationale:

- The source is unambiguous that accrual is required for GAAP conformity and that receivables and payables exist _because of_ accrual.
- A Balance Sheet cannot be correct without AR, AP, prepaid, deferred revenue and inventory carrying real balances.
- Cash basis can be derived from accrual data. Accrual cannot be derived from cash data at all.

**The derivation is not trivial, and pretending otherwise would be a mistake.** Revenue and expense settled through a receipt or payment map cleanly. Four categories do not, and each needs a stated rule before the filter is built: depreciation and amortization (no cash movement ever — excluded from cash basis entirely); inventory purchases (cash basis expenses them when paid, rather than at sale); cash sales recorded without an invoice (already cash, included as-is); and owner and loan movements (not income or expense on either basis). Document 3 TR-RPT-03 must specify all four, because Document 6 §2.3 makes exact reproduction of historical cash-basis figures a rollback gate for the accrual migration.

**Product consequence.** The user chooses a _reporting basis_, not a bookkeeping method. Every report states its basis. Switching basis re-presents the same ledger; it never changes what was recorded. The cash-vs-accrual comparison view is a first-class feature, because that comparison is where the concept finally lands for a user like Nusrat.

**Migration consequence.** Existing N-FOS data was recorded cash-basis. Conversion requires generating opening AR and AP positions from the existing invoice and bill subledgers. This is specified in Document 3 §14 and sequenced in Document 6.

### 11.3 Business shape

A business declares its shape at setup, which determines which modules exist for it:

| Shape                | Inventory            | COGS        | Gross profit line                      | Example                       |
| -------------------- | -------------------- | ----------- | -------------------------------------- | ----------------------------- |
| **Service**          | Hidden               | Hidden      | Revenue = Gross Profit, stated as such | Nusrat                        |
| **Retail / trading** | Required             | Required    | Full                                   | Rafiq                         |
| **Mixed**            | Optional per product | Per product | Full                                   | A shop that also does repairs |

The source makes this necessary: a business with no goods has no COGS and its gross profit equals its revenue (AC-135). Showing a service business an empty COGS line is the kind of unnecessary complexity this product exists to remove.

### 11.4 Ownership model

Replaces the two-founder, fixed-50/50 model entirely.

- A business has one or more **owners**, each with an ownership percentage summing to 100%.
- The default is a single owner at 100%.
- Each owner has a Capital account and a Drawings account.
- Profit is not swept per transaction; it accumulates in revenue and expense accounts and lands in Retained Earnings at period close, via Income Summary. This is the standard model the source describes (AC-183, AC-184), and it replaces N-FOS's per-transaction sweep — which, per Document 5 AUD-01, never ran anyway.
- Optional allocation of retained earnings to owner capital accounts by percentage is an explicit, logged action, not automatic.

**Conflict resolved (Document 1 C-06):** the locked N-FOS architecture fixes 50/50 ownership between two named individuals as a foundational decision. The generalized product cannot carry that. The N-FOS architecture document is superseded for this product; see §11.6.

### 11.5 Semantic account roles

The engine addresses accounts by **role**, never by number (AC-039). The authoritative list is Document 3 §4.4. It includes, among others: `CASH`, `BANK`, `MOBILE_WALLET`, `ACCOUNTS_RECEIVABLE`, `INVENTORY`, `PREPAID_EXPENSE`, `ACCRUED_REVENUE`, `FIXED_ASSET`, `ACCUMULATED_DEPRECIATION`, `INTANGIBLE_ASSET`, `ACCUMULATED_AMORTIZATION`, `ACCOUNTS_PAYABLE`, `ACCRUED_LIABILITY`, `UNEARNED_REVENUE`, `NOTES_PAYABLE`, `INTEREST_PAYABLE`, `TAX_PAYABLE`, `TAX_RECEIVABLE`, `OWNER_CAPITAL`, `OWNER_DRAWINGS`, `RETAINED_EARNINGS`, `INCOME_SUMMARY`, `OPENING_BALANCE_SUSPENSE`, `SALES_REVENUE`, `SALES_RETURNS`, `SALES_DISCOUNTS`, `OTHER_INCOME`, `INTEREST_INCOME`, `COST_OF_GOODS_SOLD`, `PURCHASES`, `PURCHASE_RETURNS`, `PURCHASE_DISCOUNTS`, `FREIGHT_IN`, `INVENTORY_SHRINKAGE`, `DEPRECIATION_EXPENSE`, `AMORTIZATION_EXPENSE`, `BAD_DEBT_EXPENSE`, `INCOME_TAX_EXPENSE`, `GAIN_ON_DISPOSAL`, `LOSS_ON_DISPOSAL`, `INTEREST_EXPENSE`.

Role names are **jurisdiction-neutral** — `TAX_PAYABLE`, never `VAT_PAYABLE`. Naming a role after one country's tax would put a jurisdiction inside the accounting core, which §27 exists to prevent.

Every role must resolve to exactly one account per business. A business may rename and renumber freely; the engine is unaffected. This eliminates Document 5 AUD-27 (hard-coded account code strings in services) as a class of defect.

### 11.6 Superseded governance

`NIMIKH-FOS-ARCHITECTURE.md` v4.0 is **LOCKED** and states that capability expansion happens as a new major version, never as an edit. This document is that new major version's product contract. Specifically superseded: SEC-01 (exactly two user accounts, ever), the fixed 50/50 ownership decision, the single-entity/single-currency framing, the "private, founders only, forever" classification, the two-party dual-approval protocol, and the per-founder chart of accounts. **Everything else in the locked document — the business rules on integrity, immutability, the money floor, reconciliation before close, the audit posture, the no-stored-balances rule — carries forward and is strengthened.**

---

## 12. Product architecture overview

```
┌──────────────────────────────────────────────────────────────────┐
│  PRESENTATION                                                    │
│  Simple Business Mode  ·  Accounting Mode  ·  Learning Layer     │
│  (two presentations of one dataset — never two sets of books)    │
├──────────────────────────────────────────────────────────────────┤
│  WORKFLOW                                                        │
│  Business Actions ("What happened?")  ·  Guided flows            │
│  Onboarding  ·  Period Close checklist  ·  Reconciliation        │
├──────────────────────────────────────────────────────────────────┤
│  DOMAIN ENGINES                                                  │
│  Transaction Engine   — action → journal entry                   │
│  Inventory Engine     — layers, costing, COGS                    │
│  Depreciation Engine  — schedules, amortization                  │
│  Adjustment Engine    — accruals, prepaids, deferrals            │
│  Close Engine         — closing entries, locking                 │
│  Reporting Engine     — statements, ratios, aging                │
│  Tax Engine (pluggable, jurisdiction-specific)                   │
├──────────────────────────────────────────────────────────────────┤
│  ACCOUNTING CORE                                                 │
│  Journal Posting Service (the single write gateway)              │
│  Balance Engine  ·  Chart of Accounts  ·  Fiscal Periods         │
├──────────────────────────────────────────────────────────────────┤
│  INTEGRITY                                                       │
│  DB constraint triggers  ·  Verification Engine  ·  Audit chain  │
├──────────────────────────────────────────────────────────────────┤
│  PLATFORM                                                        │
│  Tenancy  ·  Identity & roles  ·  Documents  ·  Jobs  ·  Events   │
└──────────────────────────────────────────────────────────────────┘
```

**Rules that govern this architecture:**

1. Only the Journal Posting Service writes journal entries or lines. Inherited from N-FOS, unchanged.
2. Domain engines produce _proposed_ entries; they never write. Every engine's output goes through the same gateway and the same validation.
3. Presentation performs no arithmetic. Every figure comes from the backend verbatim. Inherited from N-FOS, unchanged.
4. No stored balances. Every balance is derived from journal lines on read. Inherited from N-FOS, unchanged.
5. Simple Mode and Accounting Mode are rendering decisions over identical API responses. There is no Simple-Mode-only data and no Accounting-Mode-only data.
6. The tax engine is a plug-in with a defined contract. The accounting core has no knowledge of any jurisdiction.

---

## 13. Complete feature syllabus

The 22 modules from Document 1 §5, with MVP phasing. `M01`–`M22` are referenced by Documents 4 and 6.

| Module | Name                                | Phase                                                                                                                                                                                                                                                        |
| ------ | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| M01    | Business Setup & Onboarding         | MVP                                                                                                                                                                                                                                                          |
| M02    | Chart of Accounts                   | MVP                                                                                                                                                                                                                                                          |
| M03    | Money Locations                     | MVP                                                                                                                                                                                                                                                          |
| M04    | Business Actions (Simple Mode)      | MVP                                                                                                                                                                                                                                                          |
| M05    | Journal (Accounting Mode)           | MVP                                                                                                                                                                                                                                                          |
| M06    | General Ledger & T-Accounts         | MVP                                                                                                                                                                                                                                                          |
| M07    | Trial Balance                       | MVP                                                                                                                                                                                                                                                          |
| M08    | Customers, Invoicing & Receivables  | MVP                                                                                                                                                                                                                                                          |
| M09    | Vendors, Bills & Payables           | MVP                                                                                                                                                                                                                                                          |
| M10    | Products & Inventory                | Phase 2                                                                                                                                                                                                                                                      |
| M11    | Cost of Goods Sold Engine           | Phase 2                                                                                                                                                                                                                                                      |
| M12    | Fixed Assets & Depreciation         | Phase 2                                                                                                                                                                                                                                                      |
| M13    | Intangibles & Amortization          | Phase 2                                                                                                                                                                                                                                                      |
| M14    | Accruals, Prepaids & Deferrals      | MVP (prepaid, deferred revenue, accruals, **and the loan register** — the loan's current-vs-long-term split is a Balance Sheet requirement per FR-151, so it cannot lag the Balance Sheet) / Phase 2 (units-of-production usage capture, advanced schedules) |
| M15    | Period Close                        | MVP                                                                                                                                                                                                                                                          |
| M16    | Financial Statements                | MVP (BS, IS, RE) / Phase 2 (CF)                                                                                                                                                                                                                              |
| M17    | Financial Ratios & Analysis         | Phase 2                                                                                                                                                                                                                                                      |
| M18    | Dashboard                           | MVP                                                                                                                                                                                                                                                          |
| M19    | Learning Layer                      | MVP (core) / continuous                                                                                                                                                                                                                                      |
| M20    | Integrity, Audit & Verification     | MVP                                                                                                                                                                                                                                                          |
| M21    | Import, Export & Accountant Handoff | MVP (export) / Phase 2 (import)                                                                                                                                                                                                                              |
| M22    | Tax Boundary                        | Phase 3                                                                                                                                                                                                                                                      |

---

## 14. Feature requirements

Requirements are `FR-nn`. Each states what the user inputs, where, and what the software computes — the three questions every feature must answer.

### M01 — Business Setup & Onboarding

| ID    | Requirement                                                                                                                                                                                                                                                              |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| FR-01 | Create a business: name, type (service / retail / mixed), fiscal year start month, functional currency, address, tax identifiers. **Computes:** tenant provisioning, fiscal period grid, module visibility.                                                              |
| FR-02 | Select a Chart of Accounts template by business type; the seeded chart is fully editable afterwards. **Computes:** the account set with all semantic roles bound.                                                                                                        |
| FR-03 | Set the reporting basis (cash or accrual) with a plain-language explanation of the difference and its effect. Changeable at any time; it changes presentation only.                                                                                                      |
| FR-04 | Set materiality and capitalization thresholds, with sensible defaults. **Computes:** capitalize-vs-expense suggestions, reconciliation tolerance.                                                                                                                        |
| FR-05 | Add money locations (bank, mobile wallet, cash) with opening balances.                                                                                                                                                                                                   |
| FR-06 | Opening balances wizard for a migrating business: enter balances per account; the system posts one balanced opening entry. **Computes:** the balancing entry; if it does not balance, the difference goes to a clearly named suspense account with a task to resolve it. |
| FR-07 | Guided first-run: a checklist of setup steps with progress, each step skippable and resumable, and the ability to start recording before setup is complete.                                                                                                              |
| FR-08 | Invite users and assign roles.                                                                                                                                                                                                                                           |

### M02 — Chart of Accounts

| ID    | Requirement                                                                                                                                                                                                                                                   |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-10 | Full CRUD on accounts: name, type, parent, code, description, semantic role. **Computes:** normal balance from type; next free code in the correct block; statement placement. _(Closes Document 5 AUD-26 — the chart is currently read-only.)_               |
| FR-11 | Parent/subaccount hierarchy with rollup on every report.                                                                                                                                                                                                      |
| FR-12 | Archive an account; blocked while it carries a non-zero balance, with the balance and a route to clear it shown.                                                                                                                                              |
| FR-13 | Contra accounts, with the companion account declared and net presentation on statements.                                                                                                                                                                      |
| FR-14 | Liquidity classification (current / non-current), expense classification (operating / non-operating), and cash-flow classification (operating / investing / financing) per account, defaulted by type and overridable. **Computes:** every statement section. |
| FR-15 | Simple Mode never shows the chart of accounts. It shows **categories** — the same accounts, presented by name, grouped by what they are for, with no codes.                                                                                                   |

### M03 — Money Locations

| ID    | Requirement                                                                                                                                                                                                                        |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-20 | Create bank, mobile wallet and cash locations. **Computes:** live balance, always derived.                                                                                                                                         |
| FR-21 | Transfer between locations. **Computes:** the two-sided entry; the explanation that this is not income or expense.                                                                                                                 |
| FR-22 | A location may not go below zero unless overdraft is explicitly enabled with a limit. **Computes:** rejection with a plain-language reason naming the location and the shortfall.                                                  |
| FR-23 | Bank statement import and reconciliation with automatic matching, ambiguity resolution, correction posting, and a completion report requiring the difference to be exactly zero. _(Exists in N-FOS; keep, improve the import UX.)_ |

### M04 — Business Actions (Simple Mode)

| ID    | Requirement                                                                                                                                                                                                                                                                                                                                                                   |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-30 | **The "What happened?" picker** — a grouped, searchable list of business actions in the user's language: _I got paid · I sold something · A customer paid an invoice · I paid for something · I received a bill · I paid a bill · I bought stock · I sold stock · I bought equipment · I moved money · I put money in · I took money out · I lent/borrowed · Something else._ |
| FR-31 | One guided form per action, collecting only business facts: who, what, how much, when, from/to where, and optional proof. **The user never selects an account by code, never chooses a side, never balances anything.**                                                                                                                                                       |
| FR-32 | **Plain-language confirmation after every action**, stating what changed and the resulting balances, with a link to view the accounting. _(Closes Document 5 AUD-32 — the single largest UX gap.)_                                                                                                                                                                            |
| FR-33 | An "explain this" affordance on every confirmation, revealing the entry that was produced with each line described in words.                                                                                                                                                                                                                                                  |
| FR-34 | Attach proof (photo or file) to any action, capturable from a phone camera.                                                                                                                                                                                                                                                                                                   |
| FR-35 | Recent actions are repeatable in one tap with amount and date editable.                                                                                                                                                                                                                                                                                                       |
| FR-36 | Every action is reversible from Simple Mode, described as _"undo this — it will show as a correction, and the original stays in your records."_                                                                                                                                                                                                                               |
| FR-37 | The action catalogue extends as engines land. No action ever appears whose accounting the engine cannot produce correctly.                                                                                                                                                                                                                                                    |

### M05 — Journal (Accounting Mode)

| ID    | Requirement                                                                                                                                                                                                           |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-40 | Manual multi-line journal entry: date, description, reference, lines of (account, debit, credit), attachments, tags. **Computes:** running balance check as you type; posting is rejected until debits equal credits. |
| FR-41 | Every entry carries a gap-free reference number assigned by the database.                                                                                                                                             |
| FR-42 | Entries are immutable. Corrections are reversals carrying a reason; an entry may be reversed at most once; original and reversal are permanently cross-linked and both visible.                                       |
| FR-43 | Journal list with filters: date range, entry type, account, party, amount range, created-by, source module; full-text search on description and reference.                                                            |
| FR-44 | Entry detail: lines with account names and codes, the source action, linked documents, the audit history, and the reversal relationship.                                                                              |
| FR-45 | Recurring entry templates.                                                                                                                                                                                            |
| FR-46 | Every entry states its origin — which business action or engine produced it.                                                                                                                                          |

### M06 — General Ledger & T-Accounts

| ID    | Requirement                                                                                                                                                                                          |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-50 | Per-account ledger: opening balance, every entry with date, reference, description, counter-account, debit, credit, running balance, closing balance. Filterable by date range.                      |
| FR-51 | T-account visualisation for any account and period: debits left, credits right, opening and closing balances, totals.                                                                                |
| FR-52 | **Drill-through from every figure on every report** to the ledger entries that produce it, and from a ledger line to its journal entry, and from a journal entry to its source action and documents. |
| FR-53 | Export ledger to CSV and PDF.                                                                                                                                                                        |

### M07 — Trial Balance

| ID    | Requirement                                                                                                                                                                                                        |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| FR-60 | Trial Balance as of any date, with debit and credit columns, totals, and an explicit balanced/not-balanced verdict. _(Closes Document 5 AUD-28 — no as-of-date today.)_                                            |
| FR-61 | Unadjusted / Adjusted toggle.                                                                                                                                                                                      |
| FR-62 | Abnormal balances flagged with a plain-language explanation of what an abnormal balance in that account type usually means.                                                                                        |
| FR-63 | The report states, in plain language, **what a trial balance cannot catch** — a wrong-account posting, an omitted entry, a duplicated entry — and links to the Verification Report, which does catch some of them. |
| FR-64 | Export to CSV and PDF.                                                                                                                                                                                             |

### M08 — Customers, Invoicing & Receivables

| ID    | Requirement                                                                                                                                                                                                                  |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-70 | Customer records: name, contact, address, payment terms, credit limit, notes, tags. **Computes:** balance, aging, payment behaviour, activity history.                                                                       |
| FR-71 | Invoices: numbered, dated, line items (description, quantity, unit price, amount, tax), terms, due date, notes. **Computes:** number, due date from terms, subtotals, tax, total, and the AR posting under accrual.          |
| FR-72 | Quotes/estimates convertible to invoices.                                                                                                                                                                                    |
| FR-73 | Record a receipt against one or more invoices, with partial payment and allocation. **Computes:** allocation, remaining balance, the entry reducing AR — never creating revenue — and a confirmation that says exactly that. |
| FR-74 | Credit notes and refunds.                                                                                                                                                                                                    |
| FR-75 | **AR Aging report**: per customer per bucket (Current, 1–30, 31–60, 61–90, 90+), with totals, drill-down to invoices, and an as-of date. _(Closes Document 5 AUD-33.)_                                                       |
| FR-76 | **Customer statement of account**: opening balance, transactions, closing balance, for any period, as a sendable PDF. _(Closes Document 5 AUD-34.)_                                                                          |
| FR-77 | Bad debt write-off with reason. **Computes:** the entry to bad debt expense and AR.                                                                                                                                          |
| FR-78 | Recurring invoices.                                                                                                                                                                                                          |
| FR-79 | Invoice branding: logo, colours, terms, footer.                                                                                                                                                                              |

### M09 — Vendors, Bills & Payables

| ID    | Requirement                                                                                                                                                                                      |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| FR-80 | Vendor records mirroring FR-70.                                                                                                                                                                  |
| FR-81 | Bills with line items, category or product allocation, terms and due date. **Computes:** the AP posting under accrual, routed to expense, inventory or fixed asset depending on what was bought. |
| FR-82 | Record a payment against one or more bills with allocation. **Computes:** the entry reducing AP — never creating expense — and a confirmation saying so.                                         |
| FR-83 | **AP Aging report**, mirroring FR-75.                                                                                                                                                            |
| FR-84 | Vendor statement, mirroring FR-76.                                                                                                                                                               |
| FR-85 | Recurring bills and subscriptions with renewal reminders. _(Exists in N-FOS; keep.)_                                                                                                             |
| FR-86 | Payment calendar showing what is due when against projected cash.                                                                                                                                |
| FR-87 | Debit notes and vendor credits.                                                                                                                                                                  |

### M10 — Products & Inventory

| ID    | Requirement                                                                                                                                                                                                                                 |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-90 | Product and service records: name, SKU, type (stock / non-stock / service), unit, sale price, purchase price, category, reorder level.                                                                                                      |
| FR-91 | Choose the inventory system per business: **perpetual** or **periodic**, with a plain-language explanation of the trade-off — perpetual always knows what you hold and costs more to run; periodic is cheaper and only knows at count time. |
| FR-92 | Choose the costing method: **FIFO, LIFO, weighted average, or specific identification** (the last only for serialized items). **Computes:** COGS, ending inventory, and remaining layers per method.                                        |
| FR-93 | A **method-comparison preview** at setup showing what the same facts produce under each method, since the choice changes both reported profit and reported assets.                                                                          |
| FR-94 | Purchases increase inventory (perpetual) or purchases (periodic), including purchase returns, purchase discounts and freight-in.                                                                                                            |
| FR-95 | Sales consume inventory layers oldest-first, newest-first, or at average cost per method. **Computes:** the two-entry sale — revenue and cost — in perpetual mode, invisibly to a Simple Mode user.                                         |
| FR-96 | Stock count workflow: expected quantity per item, entered counted quantity, variance, and an adjustment entry. **Computes:** shrinkage, and the honest note that periodic COGS silently absorbs shrinkage while perpetual can measure it.   |
| FR-97 | Stock valuation report: quantity and value per item and in total, at any date, with layer detail.                                                                                                                                           |
| FR-98 | Low-stock alerts against reorder levels.                                                                                                                                                                                                    |
| FR-99 | A costing-method change is a controlled, logged, explained event, never silent.                                                                                                                                                             |

### M11 — Cost of Goods Sold Engine

| ID     | Requirement                                                                                                                                                                                                                                                          |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-100 | Perpetual: COGS posted at each sale from consumed layers.                                                                                                                                                                                                            |
| FR-101 | Periodic: COGS computed at period end as Beginning Inventory + Purchases − Ending Inventory, presented as a **worksheet showing every term** — including Goods Available for Sale as an explicit subtotal — so the user can see the arithmetic rather than trust it. |
| FR-102 | The worksheet includes purchase returns, purchase discounts and freight-in as separate lines.                                                                                                                                                                        |
| FR-103 | COGS feeds Gross Profit on the Income Statement, Inventory on the Balance Sheet, and Inventory Turnover in the ratio set. No figure is computed twice.                                                                                                               |

### M12 — Fixed Assets & Depreciation

| ID     | Requirement                                                                                                                                                                                                                                                                                                                     |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-110 | Asset register: name, category, cost, purchase date, in-service date, useful life, salvage value, location, serial number, attachments.                                                                                                                                                                                         |
| FR-111 | **Capitalize-or-expense guidance** at purchase, against the materiality threshold, presented as a recommendation with the reason — never as a hard rule.                                                                                                                                                                        |
| FR-112 | Depreciation methods: **straight-line, double declining balance, units of production**. Default useful lives per category, editable.                                                                                                                                                                                            |
| FR-113 | Depreciation schedule per asset, viewable in full before it posts: per period, opening book value, depreciation, accumulated, closing book value. Double declining balance includes the final-period true-up so book value lands exactly on salvage.                                                                            |
| FR-114 | Automatic monthly depreciation posting via the scheduler, with a review-before-post option. **Computes:** the entry to depreciation expense and accumulated depreciation.                                                                                                                                                       |
| FR-115 | Disposal: proceeds, date, method. **Computes:** removal of cost and accumulated depreciation, and the gain or loss — derived mechanically as whatever makes the entry balance, with that reasoning shown. _(Closes Document 5 AUD-07 — disposal currently measures against original cost because depreciation does not exist.)_ |
| FR-116 | Fixed asset schedule report: cost, additions, disposals, depreciation, accumulated depreciation and net book value per category — the supporting schedule an accountant expects.                                                                                                                                                |

### M13 — Intangibles & Amortization

| ID     | Requirement                                                                                                                                                    |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-120 | Intangible register: patents, copyrights, trademarks, licences, software. Cost, acquisition date, **legal life and expected useful life recorded separately**. |
| FR-121 | Amortization over the **shorter** of the two lives, straight-line, with the system stating which life governs and why.                                         |
| FR-122 | Automatic posting to amortization expense and accumulated amortization.                                                                                        |
| FR-123 | Intangibles schedule report, mirroring FR-116.                                                                                                                 |

### M14 — Accruals, Prepaids & Deferrals

| ID     | Requirement                                                                                                                                                                                                      |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-130 | **Prepaid register**: amount, coverage period, category. **Computes:** the release schedule and a monthly entry moving prepaid asset into expense.                                                               |
| FR-131 | **Deferred revenue register**: amount, coverage period, revenue category. **Computes:** the recognition schedule and a monthly entry moving liability into revenue.                                              |
| FR-132 | **Accrued expense**: record an expense incurred but unpaid. **Computes:** the entry and the settlement behaviour when it is later paid.                                                                          |
| FR-133 | **Accrued revenue**: record revenue earned but unbilled.                                                                                                                                                         |
| FR-134 | **Loan register**: principal, rate, term, repayment schedule. **Computes:** periodic interest accrual, principal/interest split on repayment, and the current-vs-long-term portion split at each reporting date. |
| FR-135 | Every adjusting entry states, in one sentence, **why it exists** — what would be wrong about the period's statements without it.                                                                                 |
| FR-136 | Adjusting entries appear as proposals in the Period Close checklist for review and approval before posting.                                                                                                      |

### M15 — Period Close

| ID     | Requirement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-140 | **Close checklist in dependency order**: reconcile all money locations → post adjusting entries (accruals, prepaid releases, deferred recognition, depreciation, amortization, inventory) → review the adjusted trial balance → review the statements → post closing entries → lock the period. Each step shows status and blockers.                                                                                                                                                                                                                                                                     |
| FR-141 | The system **proposes** every adjusting entry with computed amounts; the user reviews, edits or rejects each.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| FR-142 | **Closing entries**, stated as explicit debits and credits so the direction cannot be misread: (1) _debit_ each revenue account, _credit_ Income Summary; (2) _debit_ Income Summary, _credit_ each expense account; (3) for a profit, _debit_ Income Summary and _credit_ Retained Earnings — for a loss, the reverse; (4) _debit_ Retained Earnings, _credit_ each owner's Drawings account. Posted as a reversible, clearly-labelled set. Arrow notation ("revenue → Income Summary") is deliberately avoided here because it reads as "closed into" in one document and "debit → credit" in another. |
| FR-143 | **Period locking**: a locked period rejects all postings. _(Closes Document 5 AUD-04 — fiscal periods exist and nothing consults them.)_                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| FR-144 | Reopening a locked period requires a privileged role, a reason, and is recorded in the audit trail.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| FR-145 | **Prior-period adjustment**: a correction discovered after a lock posts in the current open period, cross-referenced to the original, rather than reopening history.                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| FR-146 | Year-end close additionally rolls retained earnings forward and opens the new fiscal year.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| FR-147 | Post-close verification: every temporary account is zero for the closed period; **the change in retained earnings equals net income less distributions** (equivalently, net income equals the change in retained earnings _plus_ distributions — INV-09). Failure blocks the lock.                                                                                                                                                                                                                                                                                                                       |

### M16 — Financial Statements

| ID     | Requirement                                                                                                                                                                                                                                                                                                                                                                |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-150 | **Balance Sheet** as of any date. Current assets, non-current assets, current liabilities, long-term liabilities, equity. Comparative column against any prior date with variance. Footer asserts Assets = Liabilities + Equity explicitly. Every figure drills through.                                                                                                   |
| FR-151 | Loans split automatically into current portion (next twelve months) and long-term.                                                                                                                                                                                                                                                                                         |
| FR-152 | **Income Statement** for any period: Revenue, COGS, Gross Profit, Operating Expenses, Operating Income, Other Income, Other Expenses, Net Income. Monthly, quarterly, annual, custom, and comparative. Service businesses see Revenue = Gross Profit with a one-line explanation instead of an empty COGS section.                                                         |
| FR-153 | **Statement of Retained Earnings / Owner's Equity**: beginning balance, net income, distributions, ending balance, per owner where there are several. It is presented as **the bridge** between the other two statements, with navigation making that flow visible.                                                                                                        |
| FR-154 | **Cash Flow Statement** for any period, in **both direct and indirect presentation**, generated from the same classified ledger data. Direct is the default; indirect is available in Accounting Mode. Operating, investing and financing sections, plus net change, beginning cash and ending cash, with ending cash tied out against the sum of money-location balances. |
| FR-155 | **Cash-basis / accrual-basis toggle** on every statement, with the basis stated on the output and a one-line explanation of what changed.                                                                                                                                                                                                                                  |
| FR-156 | **Cash-vs-accrual comparison view**: the same period presented both ways, side by side, with the differences itemized — this is the screen that teaches the concept.                                                                                                                                                                                                       |
| FR-157 | Every statement exports to PDF (print-ready, branded) and CSV.                                                                                                                                                                                                                                                                                                             |
| FR-158 | Every statement figure drills through to the ledger. No exceptions, including subtotals.                                                                                                                                                                                                                                                                                   |

### M17 — Financial Ratios & Analysis

| ID     | Requirement                                                                                                                                                                                                                                                                  |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-160 | All eleven ratios plus the average-inventory input formula, per Document 1 §M15: current, quick, return on assets, return on equity, gross profit margin, debt ratio, debt-to-equity, inventory turnover, inventory period, receivables turnover, average collection period. |
| FR-161 | Each ratio shows its formula, its input figures, and a click-through to each input's source statement line.                                                                                                                                                                  |
| FR-162 | Each ratio carries a plain-language reading **and its limitation** — gross margin is not comparable across industries; a high current ratio can mean idle cash; leverage raises return on equity and risk together.                                                          |
| FR-163 | Trend chart over the last twelve periods per ratio.                                                                                                                                                                                                                          |
| FR-164 | Division by zero renders as "not meaningful", never as zero, infinity, or blank.                                                                                                                                                                                             |
| FR-165 | Ratios requiring an average show both endpoints averaged.                                                                                                                                                                                                                    |
| FR-166 | The leverage trade-off is presented as a genuine trade-off with both sides stated, never as "less debt is better".                                                                                                                                                           |

### M18 — Dashboard

| ID     | Requirement                                                                                                                                                          |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-170 | Money on hand across all locations, with a per-location breakdown.                                                                                                   |
| FR-171 | This period: revenue, expenses, gross profit, net profit, each against the prior period.                                                                             |
| FR-172 | Receivables total and overdue; payables total and due-this-week.                                                                                                     |
| FR-173 | Inventory value (retail businesses only).                                                                                                                            |
| FR-174 | Position summary: assets, liabilities, equity, net worth.                                                                                                            |
| FR-175 | Selected ratios with trend.                                                                                                                                          |
| FR-176 | **"Needs attention"**: overdue invoices, bills due, unreconciled statements, unposted adjustments, an open period past its close date, any failed integrity check.   |
| FR-177 | Recent activity in plain language.                                                                                                                                   |
| FR-178 | Every widget drills through. Every figure is backend-computed. Widgets load independently so one slow section never blocks the rest. _(Inherited from N-FOS; keep.)_ |

### M19 — Learning Layer

| ID     | Requirement                                                                                                                                                                                                                                                                                                    |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-180 | Every accounting term used in the interface is explained on hover or tap, in two sentences, with a concrete example from the user's own data where possible.                                                                                                                                                   |
| FR-181 | A searchable glossary covering every concept in Document 1.                                                                                                                                                                                                                                                    |
| FR-182 | **"What did this do to my books?"** on every posted action — the entry, described line by line in words.                                                                                                                                                                                                       |
| FR-183 | Contextual first-time explanations: the first credit sale explains receivables; the first advance received explains unearned revenue; the first equipment purchase explains depreciation; the first close explains why temporary accounts reset. Each shown once, dismissible, findable again in the glossary. |
| FR-184 | Progressive disclosure: Accounting Mode is discoverable but never forced, and the product suggests it when a user's behaviour indicates readiness.                                                                                                                                                             |
| FR-185 | Every report carries a plain-language "how to read this" section.                                                                                                                                                                                                                                              |
| FR-186 | Explanations are original writing. No text is reproduced from any source.                                                                                                                                                                                                                                      |

### M20 — Integrity, Audit & Verification

| ID     | Requirement                                                                                                                                     |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-190 | The immutable ledger, database-enforced. _(Verify deployment — Document 5 AUD-02.)_                                                             |
| FR-191 | Hash-chained audit trail of every action, with per-tenant sequencing.                                                                           |
| FR-192 | The Verification Engine re-derives all eighteen invariants from Document 1 §4 independently of production code, on a schedule and on demand.    |
| FR-193 | A user-visible Verification Report stating in plain language that the books are internally consistent, and exactly what failed if anything did. |
| FR-194 | Alerting on any verification failure.                                                                                                           |
| FR-195 | Encrypted backups with a tested restore drill.                                                                                                  |

### M21 — Import, Export & Accountant Handoff

| ID     | Requirement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-200 | Import: chart of accounts, customers, vendors, products, opening balances, historical transactions — CSV with **header auto-detection, column mapping preview, validation with per-row errors, and dry-run before commit**. _(Closes Document 5 AUD-36.)_                                                                                                                                                                                                                                                                                                                  |
| FR-201 | Bank statement import with the same mapping quality.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| FR-202 | Export every report to CSV and PDF.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| FR-203 | **Accountant Pack**: one download, for any period, assembled in tiers as the engines behind it land. **MVP tier:** trial balance (unadjusted and adjusted), general ledger, Balance Sheet, Income Statement, Statement of Retained Earnings, AR and AP aging, the adjusting and closing entry listing, and the verification report. **Phase 2 tier adds:** Cash Flow Statement, fixed asset and intangible schedules, inventory valuation, ratio summary. The pack never claims to contain a schedule for an engine that does not yet exist. _(Closes Document 5 AUD-37.)_ |
| FR-204 | Full data export in a documented open format. The user's data is theirs.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

### M22 — Tax Boundary

| ID     | Requirement                                                                                                                                                                                                                                                                             |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-210 | The accounting core is jurisdiction-neutral. No tax rate, category or rule lives in it.                                                                                                                                                                                                 |
| FR-211 | A tax module plugs in with a defined contract: tax codes, rates, category mapping, filing periods, a return summary, and its own posting rules.                                                                                                                                         |
| FR-212 | Bangladesh VAT is the first module: output and input VAT, exemptions with reason, net position, and a period return summary. It is a module, not a core assumption. _(N-FOS's flat 5% output-only VAT is the starting point and is materially incomplete — no input VAT exists today.)_ |
| FR-213 | Tax-related figures on financial statements are produced by the core (a tax payable account balance); tax _computation_ is always the module's.                                                                                                                                         |

---

## 15. User stories

Representative, not exhaustive; the full set lives in the backlog. Each carries acceptance criteria in §16.

**Simple Mode**

- As Rafiq, I want to record that I bought stock on credit, so my stock and what I owe are both right, without knowing what a payable is.
- As Rafiq, I want to record a sale and have my stock and my cost of sales update by themselves.
- As Nusrat, I want to invoice a client and see the invoice as money owed to me, not money I have.
- As Nusrat, I want to record a client's advance payment without it inflating this month's profit.
- As Rafiq, I want to photograph a receipt with my phone and attach it to the expense as I record it.
- As any owner, I want to see, right after recording something, what it did to my money — in words.
- As any owner, I want to undo a mistake without being afraid I have broken my records.

**Accounting Mode**

- As Tanvir, I want to post a multi-line journal entry with the balance check live as I type.
- As Tanvir, I want to see the T-account for Accounts Receivable for last month.
- As Tanvir, I want a trial balance as of any date, adjusted or unadjusted.
- As Farhana, I want to trace any figure on the Balance Sheet back to the entries that produced it.
- As Farhana, I want the adjusting and closing entries listed separately so I can review what was done at close.

**Reporting**

- As any owner, I want to know whether I made money last month, and how much of that was gross margin versus overhead.
- As any owner, I want to know what I own and what I owe as of today.
- As Nusrat, I want to understand why my bank balance and my profit are different numbers.
- As Rafiq, I want to know what my stock is worth right now.
- As a lender, I want standard statements I can rely on.

**Period close**

- As Tanvir, I want a checklist telling me exactly what remains before I can close the month.
- As Tanvir, I want the system to propose the adjusting entries and let me approve them.
- As Farhana, I want a closed period to be genuinely locked, so the statements I signed still reproduce.

---

## 16. Acceptance criteria

Global criteria every feature must meet, then criteria for the highest-risk features.

### 16.1 Global

Identified `GAC-nn` — global acceptance criterion. (Not `AC-nn`, which is Document 1's accounting-concept namespace.)

| ID     | Criterion                                                                                                                                        |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| GAC-01 | Every posting balances to the paisa. An unbalanced entry cannot be committed under any code path.                                                |
| GAC-02 | After any operation, Assets = Liabilities + Equity holds.                                                                                        |
| GAC-03 | Every reported figure is reproducible by re-deriving it from journal lines.                                                                      |
| GAC-04 | No posted entry is ever mutated or deleted — **including by a data migration**.                                                                  |
| GAC-05 | Every figure on every screen drills through to its source entries.                                                                               |
| GAC-06 | Simple Mode exposes no debit, credit, account code, or journal terminology anywhere — including error messages, confirmations, and empty states. |
| GAC-07 | Accounting Mode exposes the complete, unabridged accounting record.                                                                              |
| GAC-08 | Every rejection states, in the user's language, what happened and what to do about it.                                                           |
| GAC-09 | Every screen meets WCAG 2.1 AA.                                                                                                                  |
| GAC-10 | No query returns data belonging to another business, under any input.                                                                            |
| GAC-11 | Negative figures on every financial statement are presented in parentheses, the standard accounting convention the source uses throughout.       |

### 16.2 Business action posting (FR-30…FR-37)

- Every action in the catalogue produces the entry specified in Document 1 §3, verified by test.
- The confirmation names the money location, the amount, the category and the resulting balance.
- The confirmation is generated from the posted entry, not from the form input — so it cannot drift from what was recorded.
- "Explain this" shows every line with an account name and a plain-language description of that line's effect.
- No action reaches production without a test asserting its exact debit and credit treatment.

### 16.3 Inventory and COGS (FR-90…FR-103)

- FIFO, LIFO and average cost each produce the correct COGS and ending inventory for a reference dataset with changing unit costs, verified against hand-computed expected values.
- Perpetual mode produces exactly two entries per sale (revenue, cost); periodic produces one at sale and the COGS entry at period end.
- The periodic worksheet's Beginning + Purchases − Ending arithmetic is displayed term by term and equals the posted COGS.
- Ending inventory on the Balance Sheet equals the sum of remaining layers (perpetual) or the counted valuation (periodic), asserted as an invariant.
- Changing the costing method is blocked inside a closed period and logged when permitted.

### 16.4 Depreciation (FR-110…FR-116)

- Straight-line, double declining balance and units of production each produce a schedule matching hand-computed values.
- Accumulated depreciation never exceeds depreciable cost, under any method or timing.
- Double declining balance's final period trues up so closing book value equals salvage exactly.
- Disposal removes cost and accumulated depreciation in full and books the gain or loss such that the entry balances.
- Net book value equals cost minus accumulated depreciation at every point, asserted as an invariant.

### 16.5 Period close (FR-140…FR-147)

- The checklist blocks closing while any prerequisite is incomplete, naming each blocker.
- After closing, every temporary account has a zero balance for the closed period.
- The change in retained earnings equals net income less distributions, exactly.
- A posting attempt into a locked period is rejected, from every code path including imports and scheduled jobs.
- Statements for a closed period reproduce identically on re-run.
- Closing entries are reversible if the period is reopened by a privileged user with a reason.

### 16.6 Financial statements (FR-150…FR-158)

- The Balance Sheet balances, and the footer asserts it explicitly rather than leaving the reader to add up.
- Net income on the Income Statement equals net income used by the Statement of Retained Earnings, which equals the equity movement on the Balance Sheet.
- Ending cash on the Cash Flow Statement equals cash on the Balance Sheet equals the sum of money-location balances.
- Direct and indirect cash flow presentations produce identical net change in cash.
- Cash-basis and accrual-basis views of the same period each internally balance, and the difference between them is itemizable.
- Every statement states its basis, its period or date, and the time it was generated.

---

## 17. User flows

### 17.1 First run

```
Sign up → Create business (name, type, fiscal year, currency)
       → Chart of accounts template selected and explained
       → Add first money location + opening balance
       → [Migrating?] Opening balances wizard → balanced opening entry
       → Setup checklist shown, all steps skippable
       → Land on Dashboard with a single clear action: "Record what happened"
```

The user can record their first transaction before finishing setup. Nothing blocks on completeness.

### 17.2 Record a business action

```
"Record what happened" → Pick from the grouped action list
                       → Guided form (business facts only)
                       → [First time for this action?] one-screen concept explanation
                       → Post
                       → PLAIN-LANGUAGE CONFIRMATION: what changed, new balances
                       → Optional: "Show me the accounting"
                       → Return to Dashboard or record another
```

### 17.3 Invoice to cash

```
Create customer → Create invoice (lines, terms)
                → [accrual] AR posted, revenue recognized
                → Send invoice PDF
                → Invoice appears in AR aging
                → Customer pays → Record receipt, allocate to invoice(s)
                → AR reduced, money location increased
                → CONFIRMATION: "This isn't new income — you already counted
                   this sale when you invoiced. This is the money arriving."
```

### 17.4 Buy and sell stock (perpetual)

```
Add product → Record purchase (qty, unit cost, supplier, paid or on credit)
            → Inventory increases; a cost layer is created
            → Record sale (qty, price, customer, cash or credit)
            → Revenue entry + COGS entry (both invisible in Simple Mode)
            → Layers consumed per costing method
            → CONFIRMATION: "You sold 5 units for ৳12,500. They cost you
               ৳8,200, so you made ৳4,300 on this sale. You have 43 left."
```

### 17.5 Buy equipment

```
Record purchase → Amount is above the capitalization threshold
                → "This looks like equipment that will last more than a year.
                   Spreading its cost over its life will show your monthly
                   profit more accurately. Want to do that?"  [Yes / No, expense it]
                → [Yes] Asset details: useful life, salvage value, method
                → Depreciation schedule shown in full before anything posts
                → Asset created; schedule posts monthly from the in-service date
```

### 17.6 Month-end close

```
Open Close checklist for the period
  1. Reconcile every money location          [status per location]
  2. Review proposed adjustments             [each: approve / edit / reject]
     - accrued expenses, accrued revenue
     - prepaid releases, deferred revenue recognition
     - depreciation, amortization
     - inventory adjustment (periodic: from the count)
  3. Review the adjusted trial balance       [balanced verdict]
  4. Review the statements                   [BS, IS, RE, CF]
  5. Post closing entries                    [preview, then confirm]
  6. Lock the period                         [reason optional; audit logged]
→ Period locked. Statements are now reproducible and frozen.
```

### 17.7 Accountant handoff

```
Reports → Accountant Pack → Select period → Generate
       → PDF bundle + CSV data + verification report
       → Download, or share a read-only link scoped to that period
```

---

## 18. UX principles

**U1 — The interface speaks the user's language.** "Money you're owed", not "Accounts Receivable" — with the accounting term available on hover, so the user learns it by exposure rather than by requirement.

**U2 — One decision per screen.** The action picker asks what happened. The form asks for facts. The confirmation reports the outcome. These are not combined.

**U3 — Explain at the moment of relevance.** Never a manual, never an upfront tutorial. The explanation appears the first time the concept matters, once.

**U4 — Show the consequence.** Every action ends with what changed, in words, with numbers.

**U5 — Never a dead end.** Every error names the problem and the next step. Every empty state has an icon, a plain-language title, a description, and one action. _(Inherited from N-FOS's design system, which enforces exactly this.)_

**U6 — Progressive disclosure.** Simple Mode is the default. Accounting Mode is one click away and never required. The product suggests it based on behaviour, never demands it.

**U7 — Trust through traceability.** Every number is clickable down to the entries behind it. A number a user cannot verify is a number they will not trust.

**U8 — Phone-first for capture, desktop-first for analysis.** Recording happens on a phone in a shop. Reading statements happens at a desk.

**U9 — Never rely on colour alone.** An overdue amount must also say "Overdue". _(Inherited from the design system.)_

**U10 — Speed for the repeat case.** The tenth time a user records the same kind of expense should take a fraction of the time the first took.

---

## 19. Information architecture

```
Dashboard

Record            ← Simple Mode entry point
  What happened?
  Recent actions

Sales
  Customers · Quotes · Invoices · Receipts · Credit notes
  AR Aging · Customer statements

Purchases
  Vendors · Bills · Payments · Debit notes
  AP Aging · Vendor statements · Payment calendar

Inventory                              [retail / mixed only]
  Products · Stock movements · Stock counts · Stock valuation

Assets
  Fixed assets · Intangibles · Depreciation schedules · Disposals

Money
  Money locations · Transfers · Bank reconciliation · Loans

Accounting                             [Accounting Mode]
  Chart of accounts · Journal · General ledger · T-accounts
  Trial balance · Adjusting entries · Period close

Reports
  Balance Sheet · Income Statement · Statement of Retained Earnings
  Cash Flow Statement · Financial ratios
  AR/AP aging · Inventory valuation · Fixed asset schedule
  Verification report · Accountant pack

Learn
  Glossary · How to read each report · Concept explanations

Settings
  Business · Users & roles · Categories · Tax · Preferences
  Documents · Audit trail · Backups · Import/Export
```

**Mode behaviour.** Simple Mode hides the entire Accounting section and, within other sections, hides account codes, debit/credit columns and journal references. Accounting Mode shows everything. The mode is a per-user preference, switchable from the header, and it changes presentation only — never data, never permissions.

---

## 20. Navigation structure

- **Primary**: left sidebar, grouped as §19, collapsible, with Accounting hidden in Simple Mode.
- **Persistent**: a **Record** button available from every screen — the single most-used action in the product should never be more than one click away.
- **Global search**: command-palette style over customers, vendors, products, invoices, bills, entries, accounts and reports. _(Closes Document 5 AUD-38 — there is no global search today.)_
- **Contextual**: breadcrumbs on detail pages; drill-through as a first-class navigation mode with a clear path back.
- **Period selector**: global, persistent, applying to every report the user opens.
- **Mobile**: bottom tab bar — Dashboard, Record, Reports, More.

---

## 21. Page inventory

| #     | Page                                      | Mode       | Module   |
| ----- | ----------------------------------------- | ---------- | -------- |
| 1     | Dashboard                                 | Both       | M18      |
| 2     | Record — action picker                    | Simple     | M04      |
| 3     | Record — action form (one per action)     | Simple     | M04      |
| 4     | Record — confirmation                     | Simple     | M04      |
| 5     | Recent actions                            | Simple     | M04      |
| 6–7   | Customers list, Customer detail           | Both       | M08      |
| 8–10  | Quotes list, Invoice list, Invoice detail | Both       | M08      |
| 11    | Invoice editor                            | Both       | M08      |
| 12    | Receipt entry                             | Both       | M08      |
| 13    | Credit note                               | Both       | M08      |
| 14    | AR aging                                  | Both       | M08      |
| 15    | Customer statement                        | Both       | M08      |
| 16–17 | Vendors list, Vendor detail               | Both       | M09      |
| 18–20 | Bills list, Bill detail, Bill editor      | Both       | M09      |
| 21    | Payment entry                             | Both       | M09      |
| 22    | AP aging                                  | Both       | M09      |
| 23    | Vendor statement                          | Both       | M09      |
| 24    | Payment calendar                          | Both       | M09      |
| 25–26 | Products list, Product detail             | Both       | M10      |
| 27    | Stock movements                           | Both       | M10      |
| 28    | Stock count workflow                      | Both       | M10      |
| 29    | Stock valuation                           | Both       | M10      |
| 30    | COGS worksheet (periodic)                 | Both       | M11      |
| 31–32 | Fixed assets list, Asset detail           | Both       | M12      |
| 33    | Depreciation schedule                     | Both       | M12      |
| 34    | Asset disposal                            | Both       | M12      |
| 35–36 | Intangibles list, Intangible detail       | Both       | M13      |
| 37–38 | Money locations, Location detail          | Both       | M03      |
| 39    | Transfer                                  | Both       | M03      |
| 40–42 | Reconciliation list, workspace, report    | Both       | M03      |
| 43–44 | Loans list, Loan detail                   | Both       | M14      |
| 45    | Prepaid register                          | Both       | M14      |
| 46    | Deferred revenue register                 | Both       | M14      |
| 47    | Chart of accounts                         | Accounting | M02      |
| 48    | Account detail + T-account                | Accounting | M02, M06 |
| 49–51 | Journal list, Entry detail, New entry     | Accounting | M05      |
| 52    | General ledger                            | Accounting | M06      |
| 53    | Trial balance                             | Accounting | M07      |
| 54    | Adjusting entries                         | Accounting | M14      |
| 55    | Period close checklist                    | Accounting | M15      |
| 56    | Balance Sheet                             | Both       | M16      |
| 57    | Income Statement                          | Both       | M16      |
| 58    | Statement of Retained Earnings            | Both       | M16      |
| 59    | Cash Flow Statement                       | Both       | M16      |
| 60    | Cash vs. accrual comparison               | Both       | M16      |
| 61    | Financial ratios                          | Both       | M17      |
| 62    | Fixed asset schedule                      | Both       | M12      |
| 63    | Verification report                       | Both       | M20      |
| 64    | Accountant pack                           | Both       | M21      |
| 65    | Reports index                             | Both       | M16      |
| 66    | Glossary                                  | Both       | M19      |
| 67    | Business settings                         | Both       | M01      |
| 68    | Users & roles                             | Both       | M01      |
| 69    | Categories                                | Both       | M02      |
| 70    | Tax settings                              | Both       | M22      |
| 71    | Documents vault                           | Both       | M20      |
| 72    | Audit trail                               | Accounting | M20      |
| 73    | Import                                    | Both       | M21      |
| 74    | Export                                    | Both       | M21      |
| 75    | Onboarding / setup checklist              | Simple     | M01      |
| 76    | Global search results                     | Both       | —        |
| 77–79 | Login, MFA, unauthorized                  | —          | —        |

**79 pages.** N-FOS has 35, of which roughly 25 carry forward with modification.

---

## 22. Dashboard requirements

The dashboard must be readable by someone who does not know accounting, and must not lie by simplification.

| Widget          | Content                                                                                                                               | Rule                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Money on hand   | Total across locations, per-location breakdown                                                                                        | The one number every owner checks first                                                            |
| This period     | Revenue, expenses, gross profit, net profit vs. prior period                                                                          | Gross profit shown separately — it is the number that tells a retailer whether their pricing works |
| Owed to you     | AR total, overdue amount, oldest bucket                                                                                               | Links to aging                                                                                     |
| You owe         | AP total, due this week                                                                                                               | Links to payment calendar                                                                          |
| Stock value     | Inventory at cost                                                                                                                     | Retail and mixed only                                                                              |
| Position        | Assets, liabilities, equity, net worth                                                                                                | Plain-language framing: "what you'd have left if you settled everything today"                     |
| Health          | 3–4 selected ratios with trend                                                                                                        | Each with its reading, never a bare number                                                         |
| Needs attention | Overdue invoices, bills due, unreconciled statements, unposted adjustments, an open period past its close date, any integrity failure | The action list                                                                                    |
| Recent activity | Last 10 actions in plain language                                                                                                     | Links to detail                                                                                    |

**Constraints:** every figure is backend-computed; the page performs no arithmetic. Widgets load independently. Every widget drills through. Empty states explain what to do, never showing a fake zero — "not enough history yet" is the correct output when it is true.

---

## 23. Transaction system

The transaction system is the product's core mechanic and the answer to §31's three questions for every action.

### 23.1 Layers

```
Business Action  →  Posting Rule  →  Proposed Entry  →  Validation  →  Posted Entry
   (user)          (engine)         (balanced)        (invariants)   (immutable)
                                          ↓
                                    Confirmation
                                 (generated from the
                                  POSTED entry, never
                                  from the form input)
```

That last detail is a requirement, not an implementation note: the confirmation must be derived from what was actually recorded, so it can never describe something different from what happened.

### 23.2 The posting rule catalogue

Document 1 §3 is the complete, authoritative catalogue: money in, money out, transfers, inventory purchase and sale, fixed assets, corrections and close. Every rule is:

- **Declarative** — a data structure, not procedural code, so it can be tested, audited and displayed.
- **Role-addressed** — accounts by semantic role (§11.5), never by code.
- **Conditional where necessary** — inventory mode, costing method, accrual basis, tax applicability.
- **Tested individually** — no rule ships without a test asserting its exact debit and credit treatment.

### 23.3 The three questions, worked

Per the requirement that every capability answer what the user inputs, where, and what the software computes:

**Purchase of stock on credit**

- _Inputs:_ supplier, product, quantity, unit price, date, "I'll pay later", optional attachment.
- _Where:_ Record → I bought stock → guided form.
- _Computes:_ inventory increase and a new cost layer; accounts payable increase; the journal entry; the vendor's balance and aging; the effect on the Balance Sheet; and — critically — **no expense**, because buying stock is not a cost until it is sold. The confirmation says exactly that, because it is the misunderstanding this transaction most often causes.

**Sale of stock for cash (perpetual)**

- _Inputs:_ customer (optional), product, quantity, price, money location, date.
- _Where:_ Record → I sold something.
- _Computes:_ revenue entry; cost entry consuming layers per the costing method; stock quantity and value; gross profit on this sale; money location balance; the effect on the Income Statement and Balance Sheet.

**Customer payment against an invoice**

- _Inputs:_ customer, amount, money location, date, which invoices.
- _Where:_ Record → A customer paid me, or from the invoice.
- _Computes:_ allocation across invoices; AR reduction; money location increase; aging update; **no revenue**, because it was already recognized at invoice.

**Equipment purchase**

- _Inputs:_ what, cost, date, money location or credit, useful life, salvage value.
- _Where:_ Record → I bought equipment.
- _Computes:_ capitalize-or-expense recommendation; the asset record; the depreciation schedule; the acquisition entry; monthly depreciation from the in-service date onward.

---

## 24. Accounting engine

### 24.1 Invariants

The eighteen invariants of Document 1 §4 (INV-01…INV-18) are the engine's contract. They are enforced at three layers: database constraints and triggers, service-layer validation, and an independent verification engine that re-derives them from first principles.

**The duplication is deliberate.** N-FOS already implements balance arithmetic twice — once in production, once in verification — specifically so a bug in one cannot pass the other. That discipline extends to every new invariant.

### 24.2 Engine rules

| ID    | Rule                                                                                                                                                                                             |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ER-01 | Every double-entry transaction balances. Enforced by a deferred database constraint at commit, plus service validation. Unbalanced data cannot exist.                                            |
| ER-02 | Ledger balances derive only from committed journal lines. No balance is ever stored, cached as authoritative, or written by any path other than posting.                                         |
| ER-03 | Financial statements derive from accounting data. No statement figure is separately maintained, hand-entered, or computed twice by different code.                                               |
| ER-04 | Historical transactions are immutable. Corrections are reversals, permanently linked, both visible. Auditability survives every correction.                                                      |
| ER-05 | Every report is reproducible: the same period, on the same data, produces the same output, indefinitely.                                                                                         |
| ER-06 | Every posting names its source — the business action, engine or import that produced it.                                                                                                         |
| ER-07 | No posting is accepted into a locked period, from any path including imports and scheduled jobs.                                                                                                 |
| ER-08 | Equity changes only through owner contribution, owner distribution, net income at close, or an explicitly classified adjustment — never as a side effect of moving money or converting an asset. |
| ER-09 | Money amounts are exact decimals. No floating point anywhere, including JSON serialization.                                                                                                      |
| ER-10 | Rounding policy is defined once. Where a split produces a residual, the residual is allocated by a single documented rule and never lost.                                                        |
| ER-11 | Every ledger row belongs to exactly one business, enforced at the database level, not only in application queries.                                                                               |
| ER-12 | Engines propose; only the posting service writes.                                                                                                                                                |

---

## 25. Inventory engine

| ID    | Requirement                                                                                                                                                                                                            |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| IE-01 | Support perpetual and periodic systems, chosen per business, with the trade-off explained in the user's terms.                                                                                                         |
| IE-02 | Support FIFO, LIFO, weighted average and specific identification.                                                                                                                                                      |
| IE-03 | Perpetual mode maintains cost layers per product: quantity, unit cost, acquisition date, source.                                                                                                                       |
| IE-04 | Sales consume layers per the costing method. Every consumption is recorded and traceable, so any COGS figure can be explained unit by unit.                                                                            |
| IE-05 | Weighted average recomputes on each purchase in perpetual mode (moving average); periodic computes once per period.                                                                                                    |
| IE-06 | Periodic mode computes COGS at period end as Beginning + Purchases − Ending, with purchase returns, discounts and freight-in as distinct components.                                                                   |
| IE-07 | The periodic path presents Goods Available for Sale as an explicit subtotal, because that term is what makes the equation legible.                                                                                     |
| IE-08 | Stock counts produce variance and an adjustment entry. Perpetual can measure shrinkage; periodic structurally cannot, and the report says so rather than implying precision it does not have.                          |
| IE-09 | Negative stock is blocked by default, with an explicit override that warns and logs.                                                                                                                                   |
| IE-10 | Inventory value at any date equals the sum of remaining layers (perpetual) or the counted valuation (periodic). Asserted as an invariant.                                                                              |
| IE-11 | Method changes are logged, explained, and blocked inside closed periods.                                                                                                                                               |
| IE-12 | LIFO carries an IFRS warning at selection, since IFRS prohibits it and Bangladesh follows IFRS. The method is implemented because the source covers it; the warning exists because the deployment reality requires it. |

---

## 26. Reporting system

| ID    | Requirement                                                                                                                                                                                                                     |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RS-01 | Every report derives from journal lines at render time. No report reads a materialized aggregate as authoritative.                                                                                                              |
| RS-02 | Every report accepts a date or date range and states it on the output.                                                                                                                                                          |
| RS-03 | Every report states its accounting basis.                                                                                                                                                                                       |
| RS-04 | Every report exports to CSV and print-ready PDF.                                                                                                                                                                                |
| RS-05 | Every figure drills through to source entries, including subtotals.                                                                                                                                                             |
| RS-06 | Comparative periods with variance, absolute and percentage.                                                                                                                                                                     |
| RS-07 | Every report carries a plain-language "how to read this".                                                                                                                                                                       |
| RS-11 | Negative figures render in parentheses, not with a minus sign — the convention the source uses on every statement it presents.                                                                                                  |
| RS-12 | Income tax expense appears as a distinct line before net income, and income tax payable as a current liability, whether or not a tax module is enabled. The core provides the line; only a tax module ever computes the amount. |
| RS-08 | Reports are generated identically in both modes; only terminology and the visibility of account codes differ.                                                                                                                   |
| RS-09 | Report generation for a closed period is deterministic and reproducible indefinitely.                                                                                                                                           |
| RS-10 | Long-running reports generate asynchronously with progress; they never block the interface.                                                                                                                                     |

---

## 27. Financial statements

Per FR-150…FR-158. The requirements that most affect design:

**All four statements are required.** N-FOS has one (P&L). The Balance Sheet, Statement of Retained Earnings and Cash Flow Statement are new, and the first two are impossible until the accrual conversion lands.

**The statements are presented as a connected set, not four separate reports.** The Statement of Retained Earnings is the bridge: it consumes net income from the Income Statement and produces the equity figure the Balance Sheet needs. The navigation must make that flow visible, because that connection is the single idea that turns four tables into an understanding of a business.

**Cross-statement tie-outs are asserted, not assumed.** Net income must agree across the Income Statement and the equity statement. Ending cash must agree across the Cash Flow Statement, the Balance Sheet and the sum of money locations. These are invariants (INV-09, INV-10), verified continuously, not checked by eye.

**Both cash flow presentations, from one source.** Direct is the default because it is readable by a non-accountant and is the form the source uses. Indirect is available for accountants and lenders. Both derive from the same classified ledger data; neither is hand-maintained; both must produce identical net change in cash.

---

## 28. Financial ratio system

Per FR-160…FR-166. The design constraint that matters most: **a ratio is never shipped as a bare number.**

Every ratio renders with five things: the value, the formula, the input figures with links to their source lines, a one-sentence reading, and its limitation. If any of those five is unavailable, the ratio does not render — it says why instead.

This follows directly from the source's own treatment, which never presents a ratio without also saying what it does and does not tell you: gross margin comparisons across industries are meaningless; leverage improves return on equity and increases risk at the same time; a rising collection period may mean a credit-policy problem. A product that shows the number and drops the caveat has made the user _less_ informed, not more.

---

## 29. User management

| ID    | Requirement                                                                                                                  |
| ----- | ---------------------------------------------------------------------------------------------------------------------------- |
| UM-01 | Self-service signup and business creation. _(N-FOS has neither — credentials are set by a server-side CLI.)_                 |
| UM-02 | Invite users to a business by email with a role.                                                                             |
| UM-03 | A user may belong to multiple businesses with a different role in each, and switches between them without re-authenticating. |
| UM-04 | Password reset, email verification, session management with device listing and revocation.                                   |
| UM-05 | MFA available to all users and **enforceable per business** by an owner.                                                     |
| UM-06 | User deactivation preserves all historical attribution. A user is never deleted from history.                                |

---

## 30. Permissions

| Role           | Capability                                                                                                                                                                 |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Owner**      | Everything, including business settings, users, period locking and reopening, and deleting the business.                                                                   |
| **Admin**      | Everything operational; cannot delete the business or change ownership.                                                                                                    |
| **Bookkeeper** | Record transactions, manage customers, vendors, products and assets, run reports. Cannot lock or reopen periods, change the chart of accounts structure, or manage users.  |
| **Accountant** | Everything a bookkeeper can do, plus journal entries, adjusting entries, chart of accounts management, period close and locking. Cannot manage users or business settings. |
| **Viewer**     | Read-only across reports and records. Records nothing.                                                                                                                     |

**Rules.** Permissions are per business, not global. Every permission check happens server-side; the client hides what it must but never enforces. Every privileged action is audit-logged with actor, timestamp and reason where applicable. Period locking, reopening, costing-method changes, chart-of-accounts structural changes and user management are all privileged.

_(N-FOS has no role model at all, and its authorization layer explicitly declines to create one. This is a rebuild, not an extension.)_

---

## 31. Audit trail

| ID    | Requirement                                                                                                                                                                                                                                                                                             |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AU-01 | Every state-changing action is recorded: actor, timestamp, business, entity, before/after where applicable, request and correlation IDs.                                                                                                                                                                |
| AU-02 | The trail is append-only and hash-chained, with database-level immutability.                                                                                                                                                                                                                            |
| AU-03 | Chain sequencing is **per tenant**. _(N-FOS uses a single global sequence by explicit decision — this must change for multi-tenancy.)_                                                                                                                                                                  |
| AU-04 | Chain verification runs on a schedule and on demand, with alerting on failure.                                                                                                                                                                                                                          |
| AU-05 | A trace view assembles the complete history of any entity.                                                                                                                                                                                                                                              |
| AU-06 | The audit trail is queryable and exportable by owners and accountants.                                                                                                                                                                                                                                  |
| AU-07 | The product states honestly that the trail is tamper-**evident**, not tamper-proof, and documents the one gap: a crash between a financial commit and the audit write can lose an event without leaving a sequence gap. _(Inherited from N-FOS, correctly documented there, and worth keeping honest.)_ |

---

## 32. Notifications

_(N-FOS has ephemeral toasts only — no notification centre, no email, no scheduled reminders.)_

| ID    | Requirement                                                                                                                                                   |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NT-01 | In-app notification centre with unread state and history.                                                                                                     |
| NT-02 | Email for: overdue invoices, bills due, subscription renewals approaching, period close due, integrity check failure, backup failure, and new-device sign-in. |
| NT-03 | Per-user preferences per channel and per category.                                                                                                            |
| NT-04 | Push notifications for the mobile PWA.                                                                                                                        |
| NT-05 | Digest options — daily or weekly — so notifications do not become noise.                                                                                      |
| NT-06 | Every notification links directly to the thing that needs attention.                                                                                          |

---

## 33. Import and export

Per FR-200…FR-204. The design constraint: **import must be forgiving and must never half-commit.**

Header auto-detection, a mapping preview the user can correct, per-row validation with readable errors, a dry-run showing exactly what will be created, and an atomic commit — either the whole import lands or none of it does. An import that partially succeeds leaves a user unable to tell what state their books are in, which is worse than an import that fails.

Every import is reversible as a unit, and is recorded in the audit trail as one event with its row count and source file checksum.

---

## 34. Search

| ID    | Requirement                                                                                                                         |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------- |
| SR-01 | Global command-palette search over customers, vendors, products, invoices, bills, journal entries, accounts, documents and reports. |
| SR-02 | Search by reference number, amount, date, party name or description.                                                                |
| SR-03 | Results grouped by type with the most relevant first.                                                                               |
| SR-04 | Keyboard accessible throughout.                                                                                                     |
| SR-05 | Every list screen has its own scoped search.                                                                                        |
| SR-06 | Search respects tenancy and permissions absolutely — a viewer never sees a result they cannot open.                                 |

---

## 35. Filtering

| ID    | Requirement                                                                                |
| ----- | ------------------------------------------------------------------------------------------ |
| FL-01 | Every list filters by date range, status, party, category and amount range, as applicable. |
| FL-02 | Filters are URL-encoded so a filtered view is shareable and bookmarkable.                  |
| FL-03 | Saved filter views per user.                                                               |
| FL-04 | Active filters are always visible and clearable in one action.                             |
| FL-05 | Filtered results export with the filter stated on the export.                              |

---

## 36. Validation

| Layer            | Responsibility                                                                                                              |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **Client**       | Immediate format feedback only — shape hints, never authority.                                                              |
| **API contract** | Schema validation on every request: types, ranges, required fields, money format.                                           |
| **Service**      | Business rules — sufficient stock, sufficient funds, period open, valid allocation, account type appropriate to the action. |
| **Engine**       | Accounting invariants — balance, sign, account type, role resolution.                                                       |
| **Database**     | Constraints and triggers as the final authority — balance, immutability, tenancy, period lock.                              |

**Rules.** Validation messages are written for the user, never surfaced as raw technical errors. Money input accepts what people actually type — commas, spaces, currency symbols — and normalizes. Dates default sensibly and are never ambiguous about format. A rejection always states what to do next.

_(Document 5 AUD-05 is a live instance of getting this wrong: a money-floor rejection currently returns HTTP 500 instead of a typed 422, because trigger errors are matched by message substring rather than by error code, and that mapping was never verified against a live database.)_

---

## 37. Error handling

| ID    | Requirement                                                                                                                                                                                                             |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EH-01 | Every error states what happened, why, and what to do — in the user's language.                                                                                                                                         |
| EH-02 | Accounting rejections explain the rule in business terms: _"This would leave your Cash on Hand at −৳2,300. You can't spend money you don't have there — try a different account, or record the money coming in first."_ |
| EH-03 | A failed action never leaves partial state. Every multi-step operation is atomic.                                                                                                                                       |
| EH-04 | Errors are logged with correlation IDs; the user sees a reference they can quote to support.                                                                                                                            |
| EH-05 | Network failures preserve unsaved form input and offer retry.                                                                                                                                                           |
| EH-06 | Integrity failures are treated as incidents: alerted, surfaced to the affected business, and never silently swallowed.                                                                                                  |

---

## 38. Empty states

Every emptyable surface has an icon, a plain-language title, a description of what will appear here, and one action. Never a bare "No data". _(Inherited from N-FOS's design system, which already enforces this across 27 screens.)_

Examples: _"No customers yet — add your first customer to start invoicing."_ · _"Nothing to reconcile — import a bank statement to check your records against the bank."_ · _"Not enough history yet"_ for a trend that genuinely cannot be computed, rather than a misleading zero.

---

## 39. Accessibility

WCAG 2.1 AA across the product. Full keyboard navigation with visible focus. Screen-reader labels on every control, including icon-only ones. Colour never the sole carrier of meaning — an overdue amount says "Overdue". 44×44px minimum touch targets. No hover-only interactions. Respect reduced-motion preferences. Financial tables use proper table semantics with headers and captions. Numeric columns use tabular figures and are right-aligned.

_(N-FOS already meets most of this. It carries forward as a requirement, not an aspiration.)_

---

## 40. Security requirements

| ID    | Requirement                                                                                                                                    |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| SC-01 | **Tenant isolation enforced at the database layer**, not only in application queries. A query bug must not be able to cross a tenant boundary. |
| SC-02 | Argon2id password hashing; enforced password policy; breach-list checking.                                                                     |
| SC-03 | TOTP MFA, available to all users, enforceable per business by an owner.                                                                        |
| SC-04 | Short-lived access tokens with rotating refresh tokens and replay detection that revokes all sessions. _(Exists in N-FOS; keep.)_              |
| SC-05 | Every endpoint authorized server-side against the user's role in the specific business.                                                        |
| SC-06 | Rate limiting globally, per tenant and per endpoint.                                                                                           |
| SC-07 | Encryption in transit and at rest; per-tenant document storage partitioning.                                                                   |
| SC-08 | Uploads: extension and MIME allowlist, size cap, server-generated storage keys, virus scanning.                                                |
| SC-09 | Encrypted backups with a tested restore drill and off-site copies.                                                                             |
| SC-10 | Full audit logging of authentication and privileged actions.                                                                                   |
| SC-11 | Dependency scanning and patching in CI.                                                                                                        |
| SC-12 | Data residency and retention policy stated; full export and deletion on request.                                                               |
| SC-13 | Session and device management with user-facing revocation.                                                                                     |
| SC-14 | New-device sign-in notification.                                                                                                               |

---

## 41. MVP scope

**MVP goal:** a service or simple retail business can keep a complete, correct set of accrual books, close a month, and produce the **Balance Sheet, Income Statement and Statement of Retained Earnings** — without accounting knowledge. The Cash Flow Statement is the one primary statement deferred to Phase 2, because it requires a fully classified accrual set across inventory and fixed assets to be correct.

**In scope:**

- Multi-tenancy, identity, roles and permissions **(the prerequisite for everything)**
- Business setup and onboarding, chart of accounts with templates and full CRUD, semantic roles
- Money locations, transfers, bank reconciliation _(carried over)_
- Business actions in Simple Mode, with plain-language confirmations
- Accrual ledger: **customers, invoices, receipts, AR** · **vendors, bills, payments, AP**
- Journal, general ledger, T-accounts, trial balance with as-of date _(Accounting Mode)_
- Core adjustments: prepaid, deferred revenue, accrued expense, accrued revenue
- Period close: checklist, adjusting entries, closing entries, period locking
- **Balance Sheet, Income Statement, Statement of Retained Earnings**
- Cash-basis and accrual-basis reporting views
- AR and AP aging; customer and vendor statements
- Dashboard, learning layer core, integrity and verification, export and accountant pack
- Audit trail with per-tenant chaining

**Explicitly deferred from MVP:** inventory and COGS, fixed assets and depreciation, intangibles and amortization, the Cash Flow Statement, financial ratios, import beyond bank statements, the tax module, notifications beyond in-app.

**MVP rationale.** Every deferred item depends on the accrual ledger and the period close being right. Inventory posts to an asset account that must exist and be trusted; depreciation posts on a schedule that requires a scheduler and a locked-period concept; the Cash Flow Statement requires classified accounts across a full accrual set; ratios require a Balance Sheet. Building any of them before the foundation would mean building them twice.

---

## 42. Phase 2

**Goal:** a retail business with stock and equipment can keep complete books, and the analytical layer arrives.

Products and inventory (perpetual and periodic; FIFO, LIFO, weighted average, specific identification) · the COGS engine with the periodic worksheet · stock counts, valuation and shrinkage · fixed assets with all three depreciation methods, schedules and auto-posting · intangibles and amortization · **Cash Flow Statement in both presentations** · the full financial ratio system · the fixed asset and inventory supporting schedules · full import with mapping and dry-run · loan register with interest accrual and current/long-term splitting · notifications · recurring invoices and bills · quotes, credit notes and debit notes.

---

## 43. Phase 3

**Goal:** depth, integration and regional fit.

Tax modules starting with Bangladesh VAT (input and output, exemptions, net position, return summary) · multi-currency with FX revaluation · budgeting and variance reporting · cash flow forecasting · projects and job costing · payment gateway integration · bank feed integration · accountant collaboration workspace with review and sign-off · a public API · a mobile app beyond the PWA · advanced analytics and anomaly detection.

---

## 44. Future opportunities

Multi-entity consolidation · industry-specific chart of accounts packs · POS integration · e-commerce integration · payroll integration (not payroll processing) · lending marketplace using the business's own verified books · benchmarking against anonymized peer data · an AI bookkeeping assistant that proposes categorizations and flags anomalies · white-label for accounting practices.

---

## 45. Product metrics

**Activation**

| Metric                                          | Target         |
| ----------------------------------------------- | -------------- |
| Setup completion within 24h of signup           | ≥70%           |
| Time to first recorded transaction              | median <10 min |
| Businesses recording ≥10 transactions in week 1 | ≥50%           |

**Correctness — the metrics that actually matter**

| Metric                                           | Target                 |
| ------------------------------------------------ | ---------------------- |
| Businesses whose ledger verification passes      | **100%, continuously** |
| Businesses whose Balance Sheet balances          | **100%**               |
| Reversal rate (corrections ÷ postings)           | <5%                    |
| Accountant-reported structural errors per period | **0**                  |
| Cross-statement tie-out failures                 | **0**                  |

**Engagement**

| Metric                                                            | Target |
| ----------------------------------------------------------------- | ------ |
| Weekly active businesses ÷ total                                  | ≥60%   |
| Median transactions per active business per week                  | ≥15    |
| Businesses completing a period close within 15 days of period end | ≥40%   |
| Businesses opening a financial statement monthly                  | ≥50%   |

**Comprehension — the philosophy's own scorecard**

| Metric                                                       | Target                         |
| ------------------------------------------------------------ | ------------------------------ |
| Users opening Accounting Mode voluntarily within 90 days     | ≥30%                           |
| Glossary or explanation engagement per active user per month | ≥1                             |
| Support tickets asking "what does this mean?"                | declining quarter over quarter |
| Median time per transaction                                  | <30s (new), <15s (repeat)      |

**Handoff**

| Metric                                               | Target |
| ---------------------------------------------------- | ------ |
| Businesses generating an accountant pack per quarter | ≥30%   |
| Accountant satisfaction with pack completeness       | ≥4.5/5 |

---

## 46. Success criteria

The product succeeds when all six hold:

1. **A non-accountant keeps correct books.** A user with no training records a month of transactions and the resulting statements are correct — verified by an independent accountant review, not by our own tests.
2. **An accountant signs them.** A qualified accountant reviews the books and finds nothing structurally wrong. They do not rebuild anything.
3. **The user understands their business better than before.** Measured by comprehension metrics and by whether they can answer, unprompted, whether they are profitable and what they own.
4. **Correctness never fails.** Ledger verification passes on every tenant, continuously. Every Balance Sheet balances. Every cross-statement tie-out holds. This is binary; there is no acceptable failure rate.
5. **The domain is fully covered.** Every concept in Document 1 has a shipped product surface, traceable through Document 4.
6. **Both business shapes work.** A service business and a retail business each complete a full period close without hitting an unsupported case.

**And one negative criterion, which is the philosophy stated as a test:** if a user has to learn accounting to use the product, the product has failed — no matter how correct its books are.

---

**End of Document 2.**

---

## Verification pass

This document was reviewed adversarially against the source book and against the other five documents before release. Corrections made are recorded in Document 1 §8 — they include three accounting errors that would have produced wrong books (the periodic COGS closing entry, the periodic COGS formula, and an inverted retained-earnings identity that would have caused a correct period close to be rejected), two source deviations now stated rather than silently followed, and four identifier-namespace collisions resolved. Anything a later reader finds that is still wrong should be added there, not fixed silently.
