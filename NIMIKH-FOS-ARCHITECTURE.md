# NIMIKH FOUNDER FINANCIAL OPERATING SYSTEM (N-FOS)

## Architecture Blueprint — v4.0 (LOCKED)

**Document status:** **LOCKED.** This is the final architecture revision before implementation. No further architecture revisions occur under this document. Any future capability expansion (multi-entity, foreign currency, new modules, etc.) happens as a new major version — V2, V3 — never as an edit to this locked v1 foundation.
**Prepared for:** Abul Bashar Maruf, Mohiuddin R (Founders, Nimikh)
**Classification:** PRIVATE — Founders only, forever.
**Companion document:** [NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md](NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md) — phases, database tables, UI/components, testing, and acceptance/exit criteria. This Architecture document contains only what should never need to change while Version 1 is being built: vision, business rules, accounting rules, database philosophy, security, and modules. The Development Specification is expected to evolve as Phase 1–6 proceed; this document is not.

**Revision history:** v1.0 (global/dual-entity vision) → v2.0 (Bangladesh-only V1 scope, real-time equity) → v3.0 (12 founder-directed business rules: Capital≠Profit, Asset Register, Client/Vendor Due, Subscriptions, Budgets, Goals, Financial Health, AI Insights, Tags, soft-delete, dashboard widgets) → **Independent Architecture Audit** (7 Critical / 6 High / 10 Medium / 6 Low findings) → **v4.0: integrates every audit finding that affects financial correctness, accounting correctness, data integrity, founder equity correctness, cash availability, database consistency, transaction consistency, or security of financial data.** Findings judged to be hardening/operational detail rather than architecture (MFA recovery process, physical key-escrow logistics, scheduled hash-chain verification, tag-table documentation nuance, and general UI polish) are intentionally deferred to the Development Specification's backlog, not because they're wrong, but because fixing them requires no schema decision and can happen at build time without risk.

---

# 0. VERSION 1 SCOPE

## 0.1 What V1 Is

A single-entity, single-currency (BDT), two-founder financial operating system for Nimikh as it operates today in Bangladesh — enterprise-grade correctness underneath, consumer-grade simplicity on top.

## 0.2 What Is Explicitly OUT of V1 (Future Version — see §30)

| Removed from V1                                              | Where it goes        |
| ------------------------------------------------------------ | -------------------- |
| Delaware / Singapore holding entity, multi-entity accounting | Future Version §30.1 |
| ERQ tracking, foreign currency / FX engine                   | Future Version §30.2 |
| USD-pegged payroll                                           | Future Version §30.3 |
| VAT/tax filing automation (beyond simple manual tagging)     | Future Version §30.4 |
| International compliance (SOC2, GDPR, HIPAA)                 | Future Version §30.5 |
| International banking (wires, Payoneer, Wise)                | Future Version §30.6 |
| International tax (transfer pricing, treaties, withholding)  | Future Version §30.7 |
| Global payment gateways (Stripe, PayPal)                     | Future Version §30.8 |

Domestic Bangladesh tax reality (NBR tax holiday until 30 June 2027, then 27.5%; 5% domestic VAT) stays in V1, simplified.

## 0.3 Foundational Decisions (Locked)

1. Fixed **50/50** founder ownership between Abul Bashar Maruf and Mohiuddin R.
2. **Personal money ≠ company money** — Capital Contribution/Return are structurally separate from Profit Allocation/Withdrawal (§6–7).
3. **The Equity Change Rule** — founder equity moves only from five specific triggers, never from transfers or asset conversions (§7).
4. **The Two-Check Rule** — every outflow needs both equity sufficiency and cash sufficiency at the specific money location, never one alone (§7.6). _(v4.0 addition)_
5. **Single shared database instance** — both founders are remote clients of one server; no local-first sync architecture (§24). _(v4.0 addition)_
6. Bank Reconciliation Engine, unified Money-Location tracking, Company Timeline, Company Asset Register, Client/Vendor Due, Subscriptions, Budgets, Goals, Financial Health Score, rule-based AI Insights, universal soft-delete, Tags, customizable dashboard widgets — all specified below.
7. Founder-grade simple UI — Apple / Notion / Linear / Stripe Dashboard quality.

---

# 1. OVERALL SYSTEM VISION

N-FOS is the private financial brain of Nimikh — used by exactly two people, Abul Bashar Maruf and Mohiuddin R, to see and control every taka the agency touches, and to always know, precisely: _what belongs to the company, what belongs to each of us personally, and how healthy is all of it._

**Design philosophy:** enterprise-grade correctness underneath (double-entry, immutable, auditable, precisely modeling the difference between capital and profit, and the difference between owning money on paper and actually having it in the bank), consumer-grade simplicity on top (a founder never sees a debit or a credit — only plain language and a number that's always right, and always actually withdrawable).

**Core guarantees:**

- Single ledger of record — every screen is a live view of one underlying journal.
- Every financial fact traces to a document.
- Nothing is ever silently edited or deleted — only reversed or archived, transparently.
- Both founders see everything, always.
- **Every taka has exactly one financial truth** — it is never simultaneously claimed by two accounts, two founders, or two conflicting balances (this is the standard this entire document is held to — see §31 for how it's enforced).

---

# 2. COMPLETE FINANCIAL ARCHITECTURE

## 2.1 Entity & Currency

```
NIMIKH  (single entity, Bangladesh)
  Functional currency: BDT
  Fiscal year: Bangladesh statutory year (July – June)
```

One entity, one currency in V1. The schema reserves entity/currency fields (unused, fixed to single values) so Future Version multi-entity/multi-currency (§30.1–30.2) is additive, never a rebuild.

## 2.2 Money-Location Model

Every real-world place value can sit is a **Money Location**:

```
MONEY LOCATIONS
├── Bank Accounts (one or more)
├── Mobile Wallet (bKash / Nagad)
├── Cash on Hand
└── Fixed Assets (non-liquid store of value — see §13 Asset Register)
```

Every money movement is one of exactly four shapes: (1) money enters the company, (2) money leaves the company, (3) money moves between locations, (4) a non-cash value changes (asset purchased, sold, or its value adjusted).

> **Clarification (v4.0):** "Money Location" is a **founder-facing conceptual grouping**, used only to compute and display total net worth. Structurally, Fixed Assets are **not** stored in the same table as liquid accounts — they live in the separate Asset Register (§13), because they carry fundamentally different attributes (category, depreciation, physical status) and are never bank-reconcilable, unlike Bank/Wallet/Cash which are. An implementer must not build one polymorphic "money location" table for all four; liquid accounts and the Asset Register are always two distinct structures joined only at display time.

**Guarantee:** `Σ(all Money Locations, at cost, including assets) = Total Company Net Worth`, rendered live on the home screen.

## 2.3 The Accounting Core — and the Equity Change Rule

Double-entry bookkeeping is the invisible engine that makes every guarantee in this document possible.

> **THE EQUITY CHANGE RULE (foundational — full treatment in §7):**
> Founder Equity changes **only** from five triggers: (1) Capital Contribution, (2) Capital Return, (3) Profit Allocation, (4) Loss Allocation, (5) a rare, dual-approved Formal Equity Adjustment.
> **Founder Equity never changes** from: a transfer between money locations, an asset conversion, or a Founder Loan being issued/repaid (§7.1, §10.3).

```
FOUNDER ACTION                    →  WHAT HAPPENS UNDERNEATH               →  TOUCHES EQUITY?
─────────────────────────────────────────────────────────────────────────────────────────────
"Client paid me ৳80,000"             Dr Bank / Cr Revenue                      No directly (sweeps via
                                                                                 Profit Allocation, §7)
"Maruf invested ৳100,000"            Dr Bank / Cr Maruf's Capital              YES — Capital Contribution
"Bought a laptop, ৳90,000"           Dr Fixed Asset / Cr Bank                  NO — asset conversion
"Paid hosting renewal ৳3,500"        Dr Expense / Cr Bank                      No directly (sweeps via
                                                                                 Loss/Profit Allocation)
"Maruf returned his ৳100,000
 investment"                         Dr Maruf's Capital / Cr Bank              YES — Capital Return
"Maruf withdrew ৳100,000 profit"     Dr Maruf's Profit Share / Cr Bank         YES — Profit Withdrawal
"Moved ৳20,000 cash to bank"         Dr Bank / Cr Cash                         NO — internal transfer
Month-end profit sweep               Dr P&L Summary / Cr Maruf's Profit Share
                                      Dr P&L Summary / Cr Mohiuddin's
                                      Profit Share (50/50, rounded per AR-09)  YES — Profit/Loss Allocation
```

## 2.4 Chart of Accounts

```
1000 ASSETS
  1100 Bank Account(s)
  1120 Mobile Wallet (bKash/Nagad)
  1150 Cash on Hand
  1200 Accounts Receivable (Client Due — §14)
  1250 Due from Founders (Founder Loans — §10.3)
  1300 Prepayments
  1500 Fixed Assets — Company Asset Register (§13), + accumulated depreciation

2000 LIABILITIES
  2100 Accounts Payable (Vendor Due — §14)
  2200 Deferred Revenue
  2300 VAT Payable
  2400 Corporate Tax Provision
  2600 Accrued Expenses

3000 FOUNDER EQUITY — split by founder AND by nature, per the Equity Change Rule
  3100 Founder Capital — Abul Bashar Maruf          (contributions − returns)
  3110 Founder Profit Share — Abul Bashar Maruf      (allocated profit/loss − profit withdrawals)
  3200 Founder Capital — Mohiuddin R
  3210 Founder Profit Share — Mohiuddin R
  3300 Retained Earnings / Company Reserve (also absorbs rounding residue, AR-09)

4000 REVENUE
  4100 Project Revenue    4200 T&M Revenue    4300 Retainer/Subscription Revenue
  4400 Consulting Revenue    4900 Discounts & Write-offs (contra)

5000 DIRECT COSTS
  5100 Salaries & Contractor Payments    5300 Project-Specific Costs

6000 OPERATING EXPENSES
  6100 Facilities    6200 Tooling & Subscriptions (§15)    6300 Marketing
  6400 Professional Fees    6500 Banking & Gateway Fees    6600 Travel & Admin    6700 Depreciation

7000 OTHER
  7300 Interest Income (if any)
```

**Why the 3100/3110 split matters:** it is the direct implementation of "Personal Money ≠ Company Money" (§6).

## 2.5 Dimensions

| Dimension                       | Purpose                                                               |
| ------------------------------- | --------------------------------------------------------------------- |
| Client / Project / Service Line | who, what, which line of business                                     |
| Founder                         | whose contribution/withdrawal/capital event                           |
| Money Location                  | which account/wallet/cash box was touched                             |
| Category                        | mandatory, drives CoA posting and Asset-vs-Expense classification     |
| Tags                            | free-form, founder-defined, for search — distinct from Category (§20) |

---

# 3. COMPLETE MODULE STRUCTURE

```
┌────────────────────────────────────────────────────────────────────────────┐
│         FOUNDER HOME — customizable widget dashboard (§28)                  │
│   Timeline · Money Snapshot · Health Score · Goals · Budgets ·               │
│   Renewals Due · Client/Vendor Due · AI Insights                            │
├────────────────────────────────────────────────────────────────────────────┤
│  M1  Ledger Engine (invisible)         M2  Money & Reconciliation           │
│  M3  Revenue, Clients & Client Due     M4  Expenses, Vendors & Vendor Due   │
│  M5  Founder Equity (Capital+Profit)   M6  Projects & Engagements           │
│  M7  Company Asset Register            M8  Subscriptions & Renewals        │
│  M9  Budgets & Goals                   M10 Financial Health & AI Insights   │
│  M11 Company Timeline                  M12 Reports                         │
│  M13 Documents Vault                   M14 Tax (simple, domestic)          │
├────────────────────────────────────────────────────────────────────────────┤
│  CROSS-CUTTING: Audit Trail · Tags · Soft-Delete/Archive ·                   │
│  Security Shell · Backup Engine · Two-Check Rule Enforcement (§7.6)         │
└────────────────────────────────────────────────────────────────────────────┘
```

Module purposes are unchanged from prior versions — see §6–§28 for the rules each module implements. (Concrete screens, tables, and components per module are specified in the Development Specification.)

---

# 4. BUSINESS RULES (V1)

## 4.1 Structural Rules

- **BR-01** Every posted transaction balances (Σdebits = Σcredits). Enforced at the database layer.
- **BR-02** No posted record is ever edited or deleted — only reversed (financial records) or archived (master data, §21). Universal across every table.
- **BR-03** Every posting records who did it, when, and from what document.
- **BR-04** A locked month rejects new postings dated inside it; unlocking requires both founders' confirmation.
- **BR-05** Invoices are numbered sequentially, gap-free.

## 4.2 Two-Founder Transparency Rules

- **BR-06** Everything either founder does is visible to the other on the Timeline the same day.
- **BR-07** Irreversible/structural actions — locking a period, restoring from backup, archiving a record with history, a Formal Equity Adjustment (§6.6), creating a Founder Loan (§10.3), or changing the Company Reserve policy (§6.5) — require **both founders'** confirmation.
- **BR-08** Ordinary money actions (income, expense, a normal withdrawal within positive equity, capital contribution) post immediately without pre-approval.
- **BR-09 (v4.0)** Dual-approval actions have **no timeout and no automatic approval**. A pending confirmation persists, visibly, until the other founder acts — the system never silently proceeds on a gated action just because time has passed. A "waiting on [founder]" state is always visible to both founders so nothing stalls unnoticed.

## 4.3 Commercial Rules (domestic)

- **BR-10** Standard invoice terms: 15 days from issue; aging auto-computed.
- **BR-11** Retainers billed quarterly in advance; unearned amount sits in Deferred Revenue.
- **BR-12** Optional 5% COLA on annual contract renewal, surfaced 30 days ahead.
- **BR-13** Project rate cards are simple versioned BDT master data.
- **BR-14** A budget change exceeding 15% flags the project for founder attention.
- **BR-15** Applicable local invoices compute 5% VAT; founder can mark exempt with a reason.

## 4.4 Money & Reconciliation Rules

- **BR-16** Every bank/wallet account must be reconciled monthly before that month can be locked (§12).
- **BR-17** Gateway/wallet fees always post separately from principal.
- **BR-18** The Money Snapshot always reconciles: cash + bank + wallet + assets = total recorded net worth, checked continuously.
- **BR-19 (v4.0)** No Money Location's tracked balance may ever be posted below zero. V1 has no overdraft concept — if an action would take a specific account negative, it is blocked regardless of any founder's or the company's overall equity position (see §7.6, the Two-Check Rule).

## 4.5 Data-Quality Rules

- **BR-20** Category is mandatory (drives CoA posting and Asset-vs-Expense classification); client/project/service-line tags applied where relevant; Tags (§20) are optional.
- **BR-21** Any expense above a founder-configurable threshold (default ৳5,000) requires an attached receipt.

## 4.6 Equity Integrity Rules

- **BR-22** A founder's Capital Balance and Profit Share Balance are always tracked and displayed separately.
- **BR-23** A withdrawal must be explicitly classified as either a **Capital Return** or a **Profit Withdrawal** — the system never guesses which bucket money comes from.
- **BR-24** No money-location transfer or asset purchase/sale ever posts a line to any Founder Equity account — enforced at the database trigger level (§31), not just application logic.
- **BR-25 (v4.0)** A Capital Return can never exceed the founder's true combined net position (Capital + Profit Share), even if their Capital Balance alone is larger — see §10.1 for the exact formula. This prevents a founder from extracting capital that losses have already absorbed.
- **BR-26 (v4.0)** Reversing any transaction that already triggered a Profit/Loss Allocation sweep always reverses the original entry and its corresponding equity sweep together, inside one database transaction — never as two separate steps (see §7.2).

---

# 5. ACCOUNTING RULES (V1)

- **AR-01 Basis:** Accrual by default, with a one-tap cash view toggle.
- **AR-02 Revenue recognition:** milestone (on delivery/acceptance), T&M (as billed), retainers (deferred, released straight-line).
- **AR-03 Expense recognition:** on bill date; prepaid subscriptions >1 month spread monthly.
- **AR-04 Asset capitalization:** governed by Category, not a value threshold alone (§13.2). Depreciation schedule optional per asset.
- **AR-05 Bad debt:** receivables aged past 90 days flagged; write-off requires both founders' confirmation.
- **AR-06 Fiscal calendar:** Bangladesh statutory year (July–June).
- **AR-07 Rounding:** 2 decimals; single currency, no FX concerns.
- **AR-08 Equity postings:** Capital Contribution/Return post only to 3100/3200 and never touch P&L. Profit/Loss Allocation posts only from the P&L summary to 3110/3210 and never touches Capital. These flows are structurally incapable of crossing (BR-24).
- **AR-09 (v4.0) Rounding on 50/50 split:** when a Profit or Loss Allocation cannot be split into two exactly equal paisa amounts, each founder's share is rounded **down** to the nearest paisa, and the residual (never more than 1 paisa) posts to Retained Earnings (3300) — never to either founder individually.
- **AR-10 (v4.0) Prior-period adjustments:** a correction discovered after its original month is locked (e.g., a late-clearing bank item found during a later reconciliation, §12) posts in the **current open period**, cross-referenced to the original month, rather than reopening locked history. Locked figures are never retroactively changed; the correction is always visible as its own dated, cross-referenced entry.

---

# 6. FOUNDER OWNERSHIP & EQUITY LOGIC

## 6.1 Personal Money ≠ Company Money

```
EXAMPLE A — Contribution                         EXAMPLE B — Return of that same capital
Maruf invests ৳100,000.                          Maruf later takes his ৳100,000 back (Capital Return).
  → Company Bank:        +৳100,000                  → Company Bank:        −৳100,000
  → Maruf's Capital:      +৳100,000                  → Maruf's Capital:      −৳100,000
  → Maruf's Profit Share:  unchanged                  → Maruf's Profit Share:  unchanged
                                                       → Company Profit:       unchanged
```

## 6.2 The Three Founder Balances

```
1. CAPITAL BALANCE      — money personally put in, minus what's been taken back.
2. PROFIT SHARE BALANCE — accumulated 50% share of company profit/loss, minus profit withdrawn.
3. LOAN BALANCE         — money taken beyond what's actually owned (§10.3); zero in the ordinary course.
```

```
MARUF                                          MOHIUDDIN
My Capital              ৳ x                    My Capital              ৳ x
My Profit Share         ৳ x                    My Profit Share         ৳ x
My Loan (if any)        −৳ x                   My Loan (if any)        −৳ x
────────────────────────────                   ────────────────────────────
What I Actually Own     ৳ x                    What I Actually Own     ৳ x
```

## 6.3 Fixed 50/50 Ownership

Every Profit/Loss Allocation splits exactly 50/50 (rounding per AR-09). Capital Balances are never forced equal — they reflect actual contributions/returns, independent of the fixed 50/50 profit ownership.

## 6.4 Contributions

Recording a contribution is an ordinary action (BR-08) — increases Capital Balance and the relevant Money Location immediately.

## 6.5 The Company Reserve

Founders may optionally hold back a portion of profit as a company reserve (3300) before the remainder splits into Profit Share balances. Off by default.

- **RES-01 (v4.0)** If an active Reserve floor exists, any withdrawal (either lane, by either founder) that would take total company liquid money below that floor triggers an explicit warning requiring the withdrawing founder's specific acknowledgment before proceeding ("This will bring reserves below your ৳X floor — continue?"). This is still an ordinary action (BR-08, no co-founder approval needed) — but it can never happen silently. Without this rule, a reserve is decorative; with it, the reserve actually restrains real cash outflow, not just the bookkeeping split.
- **RES-02 (v4.0)** Changing or disabling the Reserve policy itself is a BR-07-class dual-approved action. At the moment of disabling, the founders explicitly choose whether the accumulated 3300 balance sweeps 50/50 into Profit Share balances or stays parked.

## 6.6 Formal Equity Adjustments

Rare, guarded, manual corrections:

- **EQ-01** Requires both founders' confirmation and a mandatory written reason.
- **EQ-02** Posts as its own labeled entry type — never disguised as a normal flow.
- **EQ-03** Adjusts either Capital or Profit Share, never both in one action.

## 6.7 The Founder Equity Statement

One screen, per founder, any date range: opening Capital → contributions → returns → closing Capital, alongside opening Profit Share → allocations → withdrawals → closing Profit Share, alongside Loan activity.

---

# 7. PROFIT & LOSS ALLOCATION

## 7.1 The Equity Change Rule, in Full

Founder Equity changes **only** from: (1) Capital Contribution, (2) Capital Return, (3) Profit Allocation, (4) Loss Allocation, (5) Formal Equity Adjustment. It **never** changes from a money-location transfer, an asset conversion, or a Founder Loan being issued/repaid (those affect an asset account — Due from Founder — never an equity account directly; see §10.3).

```
EXAMPLE C — Profit Allocation                     EXAMPLE D — Profit Withdrawal (after C)
Revenue ৳1,000,000, Expense ৳200,000.              Maruf withdraws ৳100,000 from Profit Share.
Net Profit ৳800,000 → 50/50 sweep:                   → Maruf's Profit Share: −৳100,000 (now ৳300,000)
  → Maruf's Profit Share:     +৳400,000                → Company Bank: −৳100,000
  → Mohiuddin's Profit Share: +৳400,000                 → Mohiuddin, and both Capital Balances: unaffected
  → Neither Capital Balance moves.

EXAMPLE E — Internal Transfer (no equity effect)   EXAMPLE F — Asset Conversion (no equity effect)
Move ৳20,000 Bank → Cash.                          Buy a laptop for ৳90,000 with company Bank money.
  → Bank −20,000, Cash +20,000.                       → Bank −90,000, Fixed Assets +90,000.
  → No equity account touched, for either founder.     → Company net worth unchanged; no equity touched.
```

## 7.2 Enforcement

The Equity Change Rule is enforced at the **database trigger level** (BR-24): a trigger physically rejects any journal entry of type `transfer` or `asset_conversion` from posting any line to a 3100/3110/3200/3210 account, so this cannot be violated even by an application bug.

**(v4.0) Atomic reversal:** per BR-26, reversing a transaction that already triggered a sweep reverses the original entry and its equity-sweep line together, in the same database transaction. There is no code path that can reverse one without the other.

## 7.3 Real-Time, Continuous — With an Honest Caveat

Profit/Loss Allocation runs continuously (event-driven on every revenue/expense posting) — equity is always exactly current **relative to what has been recorded**. "Real-time" means real-time relative to when a founder (or reconciliation, §12) records a transaction — not omniscient knowledge of bank activity before anyone tells the system about it. This is precisely why monthly reconciliation exists: it is the safety net that catches money that moved in the real world before it was recorded.

## 7.4 Locking

A month can be locked (BR-04) for reporting cleanliness; locking does not change how equity accrues, it only freezes that month's historical figures from further edits (AR-10 governs how later-discovered corrections post without reopening it).

## 7.5 Withdrawal Availability

`Available (Profit lane)` = current Profit Share Balance (less, if a reserve is active).
`Available (Capital lane)` = per §10.1's capped formula, not the raw Capital Balance alone.
Both shown live, separately.

## 7.6 The Two-Check Rule (v4.0 — critical fix)

Before any money leaves a Money Location — as an expense payment, a Capital Return, a Profit Withdrawal, or a Founder Loan advance — **two independent checks must both pass**:

```
CHECK 1 — Equity/Liability Sufficiency
  The relevant balance (Profit Share, Capital-per-§10.1, or an approved liability)
  is sufficient for the requested amount.

CHECK 2 — Cash Sufficiency
  The SPECIFIC Money Location selected (that exact bank account, wallet, or cash box)
  currently holds enough money, right now, to cover the amount.
```

**Neither check alone is sufficient.** A founder's total equity being large does not authorize an outflow from a specific account that doesn't itself hold the money — for example, a founder's Profit Share may show ৳400,000 while the company's actual bank balance is ৳50,000 because the rest of net worth sits in Fixed Assets or uncollected Client Due (§14). The withdrawal screen always shows both the equity-available number and the cash-available number, and blocks on whichever is lower. No Money Location may ever be posted below zero (BR-19).

**Concurrency (v4.0):** every check-then-post sequence in this section executes inside a single serializable database transaction with row-level locking on every Money Location and equity account involved, so that two near-simultaneous actions (either founder, or one founder on two devices) can never both pass their checks and together overdraw an account. This is enforced by the database engine itself, not application logic — see §31.

This depends on N-FOS being a **single shared database instance** (§0.3-D5, §24) — both founders are remote clients of one server, never two independently-synced local copies, which is what makes a serializable-transaction guarantee actually meaningful.

---

# 8. EXPENSE RULES

- **EX-01** Every expense maps to a Category (jargon-free labels).
- **EX-02** Receipt required above ৳5,000 (configurable).
- **EX-03** Recurring subscriptions are managed through §15, not as loose repeated expenses.
- **EX-04** If a founder personally pays a company expense (or vice versa), it posts as a normal expense/income **plus** an equal Capital or Profit adjustment to that founder's balance, classified per BR-23.
- **EX-05** Expenses tied to a client project carry the project tag.
- **EX-06** Salary/contractor payments post through a monthly payroll entry (BDT only).
- **EX-07** Category budgets (§16) nudge, don't block, when trending over.
- **EX-08 Asset classification:** Equipment / Furniture / Electronics / Vehicle categories (or a manual flag) post to Fixed Assets (§13), never to an expense account, regardless of amount.
- **EX-09 (v4.0)** Every expense payment is itself subject to the Two-Check Rule (§7.6) — an expense cannot post as paid from a Money Location that doesn't currently hold enough money (it can still be recorded as an unpaid bill / Vendor Due, §14.2, if cash isn't yet available).

---

# 9. REVENUE RULES

- **RV-01** Revenue only enters through an invoice (or a credit note reversing one).
- **RV-02** Pricing model drives recognition timing.
- **RV-03** A milestone marked "delivered" but not invoiced within 7 days triggers a founder nudge.
- **RV-04** Active retainers auto-draft their advance invoice 15 days before the period starts.
- **RV-05** Discounts post visibly to a contra account.
- **RV-06** Every client accumulates a "usually pays in X days" score.
- **RV-07** Any client approaching 25% of trailing-12-month revenue triggers a concentration note.
- **RV-08** VAT tagging happens at invoice creation, editable per invoice.
- **RV-09** Every invoice/engagement feeds Client Due (§14) automatically.

---

# 10. WITHDRAWAL RULES

## 10.1 Two Explicit Lanes (BR-23), Correctly Bounded (v4.0)

- **"Return My Capital"** — draws from Capital Balance, but is capped, per BR-25, at:

  ```
  Available Capital Return = max(0, Capital Balance + min(0, Profit Share Balance))
  ```

  In plain terms: if Profit Share is currently negative (losses absorbed exceed profit ever earned), the amount returnable from Capital is reduced by that shortfall, down to a floor of zero.

  **Worked example:** Maruf's Capital Balance is ৳500,000; his Profit Share Balance is −৳600,000 (his 50% share of accumulated losses). His true net position is −৳100,000. Available Capital Return = max(0, 500,000 + (−600,000)) = **৳0**. He cannot return any capital until his Profit Share recovers, even though his Capital Balance alone still shows ৳500,000 — because that capital has already been absorbed by losses attributed to him.

- **"Withdraw My Profit"** — draws from Profit Share Balance only, uncapped by Capital.

Each lane shows its own available amount live (already netting the cap above), and both are additionally bounded by the Two-Check Rule (§7.6) — a founder cannot withdraw more than the specific Money Location actually holds, even if their equity lane shows more available.

## 10.2 Ordinary Withdrawal Rules

- **WD-01** Either lane posts immediately (BR-08).
- **WD-02** The system will never let either balance go negative through an ordinary withdrawal.
- **WD-03** Every withdrawal records amount, lane, money location, date — checked during the next reconciliation (§12).
- **WD-04** Both founders always see both founders' full withdrawal history.

## 10.3 Founder Loan (beyond-equity advance)

- Posts as `Dr Due from [Founder] (1250) / Cr Money Location` — an asset (a claim on the founder), never a negative equity posting (§7.1).
- **Always requires the other founder's confirmation** (BR-07).
- Also subject to the Two-Check Rule (§7.6) — a loan cannot draw more than the source Money Location holds.
- Repayment reverses the same way; no approval needed to repay one's own loan.
- Displayed prominently on that founder's equity view: "What I Actually Own" (§6.2) nets out any outstanding loan.

---

# 11. CASH FLOW LOGIC

- **CF-01** The Money Snapshot is the primary cash-flow view: total by location, updated on every transaction.
- **CF-02** Runway = current liquid money ÷ average monthly expenses (trailing 3 months).
- **CF-03** A simple forward view lists known outflows for the next 4–6 weeks (payroll, subscription renewals §15, Vendor Due §14.2).
- **CF-04** Collections view feeds Client Due (§14.1).

---

# 12. BANK RECONCILIATION ENGINE

## 12.1 The Monthly Workflow

Upload statement → auto-match against internal transactions → founder reviews only what didn't auto-match → Reconciliation Report generated → account marked Reconciled → a month cannot lock (BR-04) until every account tied to it is Reconciled (BR-16).

## 12.2 Automatic Matching Logic

| Outcome                    | Condition                                          | System behavior                                       |
| -------------------------- | -------------------------------------------------- | ----------------------------------------------------- |
| Matched                    | Amount exact, date within ±3-day tolerance         | Auto-confirmed                                        |
| Wrong amount               | Same date/reference, amount differs                | Flagged; correcting entry proposed                    |
| Wrong date                 | Same amount/reference, date differs                | Flagged; corrected via reversal + re-entry            |
| Duplicate entry            | Two internal entries match one line, or vice versa | Flagged; duplicate reversed once confirmed            |
| Unknown deposit/withdrawal | No plausible internal match                        | Founder must classify before reconciliation completes |
| Outstanding transaction    | Internal entry exists, no statement line yet       | Carries forward                                       |
| Balance mismatch           | Statement closing ≠ book + outstanding             | Hard stop until explained or zero                     |

**(v4.0)** An "unknown" item's classification is not limited to revenue/expense — it may resolve to **any** transaction type, including a Capital Contribution, Capital Return, Profit Withdrawal, or Founder Loan repayment. Whichever type it resolves to, the normal rules for that type (§6, §7, §10) apply, dated to when the money actually moved. Corrections to an already-locked month follow AR-10 (prior-period adjustment), never reopening locked history.

## 12.3 The Reconciliation Report

Auto-generated per account per month: opening/closing statement balance, confirmed deposits/withdrawals, adjusted book balance, the difference (should be ৳0), and an itemized list of unknowns, duplicates, and corrections. Stored in the Documents Vault, feeds AI Insights (§19).

## 12.4 Ingestion

CSV import (column-mapped once per bank), manual row-entry grid, bKash merchant statements — all through the same matching engine.

---

# 13. COMPANY ASSET REGISTER

## 13.1 Why

Equipment the company buys is not spending that disappears — it is something the company owns.

## 13.2 Classification Rule (category-driven, not threshold-driven)

- **AS-01** Any purchase categorized Equipment / Furniture / Electronics / Vehicle (or manually flagged) posts to Fixed Assets, never expense, regardless of amount.
- **AS-02** A simple toggle at entry time: _"Is this a one-time expense, or something the company now owns?"_ — sensibly defaulted by category, always overridable.

## 13.3 The Asset Register

Every asset record: name, category, purchase date, cost, status (In Use / Idle / Sold / Disposed), notes.

## 13.4 Depreciation (optional, simple)

- **AS-03** Assets above a capitalization threshold (default ৳50,000) get a straight-line depreciation schedule if founders want it; smaller items can be held at cost indefinitely.
- **AS-04 (v4.0 clarified)** Once a depreciation schedule exists for an asset, the monthly depreciation expense **auto-posts** on schedule — exactly like the subscription auto-draft pattern (§15.2) — rather than requiring a manual entry every month, so it is never forgotten or applied inconsistently.
- **AS-05** Selling/disposing an asset is a tracked event (Dr Bank / Cr Fixed Asset, gain/loss to Other Income/Expense), never a silent removal.

## 13.5 Reporting

The Asset Register is its own searchable list (by tag, §20) and a total figure ("Company Assets: ৳x") on the Money Snapshot.

---

# 14. CLIENT DUE & VENDOR DUE

## 14.1 Client Due

```
Client Due = Agreed Project Value − Σ(all payments received to date)
```

**(v4.0 clarification)** An advance is simply an early payment — it is never subtracted a second time when a later milestone payment arrives. There is exactly one running total of payments received per project; "advance" is a label describing _when_ money arrived, not a second bucket to net separately.

- **DU-01** Shown per project, aggregated per client, and as a Total Client Due figure company-wide.
- **DU-02** Always derived live from invoices/receipts — never manually maintained.
- **DU-03** Overdue Client Due (past the 15-day term, BR-10) is visually distinguished.

## 14.2 Vendor Due

```
Vendor Due = Bill Amount − Amount Paid
```

- **DU-04** Shown per vendor and as a Total Vendor Due figure.
- **DU-05** Feeds the 4–6 week cash-flow forward view (CF-03).

---

# 15. SUBSCRIPTIONS & RENEWAL REMINDERS

- **SUB-01** Every recurring tool (domain, hosting, Figma, OpenAI, Cursor, Claude, GitHub, etc.) registered once: name, category, amount, cycle, renewal date, payment method, owning founder.
- **SUB-02** Reminder 14 days before every renewal (configurable).
- **SUB-03** One-tap "Mark as Renewed/Paid" auto-creates the categorized expense entry (also subject to the Two-Check Rule, §7.6).
- **SUB-04** A "Renewals Due" widget shows what's coming up soonest.
- **SUB-05** Lapsed/cancelled subscriptions are archived (§21), never deleted.

---

# 16. BUDGETS

- **BUD-01** A founder can set a budget for any category, for any month.
- **BUD-02** Used/Remaining update live as expenses post.
- **BUD-03** Visual progress indicator; alerts at 90%/100% (nudge, not a block).
- **BUD-04** Optional per category.
- **BUD-05** Budget vs. actual is a standing report and feeds AI Insights.

---

# 17. GOALS

- **GL-01** Monthly Revenue Goal, Expense Limit, Profit Goal, Savings Goal.
- **GL-02** Live progress percentage against each.
- **GL-03** Entirely founder-set; the system never invents a target.
- **GL-04** Status (on track / behind / achieved) surfaces on the dashboard and feeds AI Insights.

---

# 18. FINANCIAL HEALTH SCORE

## 18.1 What It Is

A single composite number: `Financial Health 92% — Excellent`.

## 18.2 What Feeds It (default weights, founder-adjustable)

| Factor                  | Measures                                             | Weight |
| ----------------------- | ---------------------------------------------------- | ------ |
| Cash Runway Adequacy    | months of runway (CF-02) vs. a healthy target        | 30%    |
| Profit Trend            | this month vs. trailing average                      | 25%    |
| Expense Control         | actual spend vs. budgets (§16)                       | 20%    |
| Reserve Adequacy        | whether an active reserve floor (§6.5) is being met  | 15%    |
| Reconciliation Currency | whether all accounts are reconciled up to date (§12) | 10%    |

## 18.3 Scoring Bands

`90–100% Excellent · 75–89% Good · 60–74% Fair · 40–59% Needs Attention · below 40% Critical` (founder-adjustable).

- **FH-01** Recomputes continuously (or at minimum daily).
- **FH-02** Always traces to its factor breakdown — never a black box.
- **FH-03** History kept, so trend is visible over time.

---

# 19. AI INSIGHTS ENGINE

## 19.1 What It Is

Plain-language, automatically generated observations (e.g., _"Marketing expense increased 18% this month," "2 transactions in your bank statement are still unmatched," "Cash flow is healthy."_).

## 19.2 How V1 Generates Them (honest scope)

**Rule-based and statistical**, not a general-purpose AI model — fast, explainable, fully traceable.

| Insight type               | Trigger rule                                                   |
| -------------------------- | -------------------------------------------------------------- |
| Category spend change      | Month-over-month change beyond a threshold (default ±15%)      |
| Unusual single transaction | Significantly larger than that category's recent average       |
| Profit trend               | This month vs. last month, vs. trailing 3-month average        |
| Reconciliation gaps        | Any unmatched/unknown items still open                         |
| Cash flow status           | Runway and Financial Health Score crossing a "watch" threshold |
| Budget status              | A budget crossing 90%/100%                                     |
| Client Due status          | An amount becoming overdue                                     |
| Goal status                | A goal falling behind pace                                     |

- **AI-01** Every insight is logged, dismissible, traceable.
- **AI-02** A true ML/LLM-driven insight layer is a **Future Version** enhancement (§30.9) — V1 ships the deterministic version first because it is trustworthy from day one.

---

# 20. TAGS

- **TAG-01** Free-form, founder-defined, many-per-record — distinct from the mandatory accounting Category.
- **TAG-02** Suggested starter set (editable): Marketing, Office, Urgent, Tax, Recurring, Subscription, Client, Internal.
- **TAG-03** Drives fast search/filtering across the Timeline, Reports, and Documents Vault.
- **TAG-04** Archived, never deleted, if unused (§21).

---

# 21. DATA LIFECYCLE: SOFT DELETE EVERYWHERE

- **DL-01** Nothing is ever hard-deleted. Every table carries an `archived_at` marker instead of a delete path.
- **DL-02** Archiving a record with financial history is BR-07-class; archiving something with no history is BR-08-class.
- **DL-03** Archived records disappear from active pick-lists but remain fully visible in historical reports, Timeline, and search.
- **DL-04** Restoring an archived record is always possible and always logged.

---

# 22. AUDIT TRAIL STRATEGY

- **AT-01** Every create/post/reverse/archive/reconcile/export/login/backup action writes an append-only event.
- **AT-02** Events are hash-chained so retroactive tampering is detectable.
- **AT-03** The financial trail (reversal-only journal) and the behavioral trail (event log) are separate but cross-referenced.
- **AT-04** Retained for the life of the company, minimum 7 years.
- **AT-05** Any number anywhere can be tapped to "Trace" — drilling to journal entries, then documents, then events. Three taps, always.
- **AT-06** The Company Timeline (§27) is the friendly front door onto this same event history.
- **AT-07 (v4.0)** All event timestamps are **server-assigned**, never taken from a founder's device clock — this keeps Timeline ordering and hash-chain sequencing unambiguous regardless of any device's local clock accuracy.

---

# 23. DOCUMENT MANAGEMENT STRATEGY

- **DM-01** Every file stored with metadata: type, counterparty, date, linked record, uploader, checksum, tags.
- **DM-02** Documents attach directly to the record they evidence; unclassified uploads sit in a visible inbox.
- **DM-03** Ingestion: drag-drop, email-in, mobile photo capture.
- **DM-04** Checksum-addressed; replacing creates a new version, never overwrites.
- **DM-05** 7-year minimum retention; archived, never deleted.

---

# 24. SECURITY STRATEGY

- **SEC-01** Exactly two user accounts, ever.
- **SEC-02** Strong passphrase + mandatory TOTP MFA; session timeout; re-auth for sensitive actions.
- **SEC-03** Data encrypted at rest and in transit.
- **SEC-04 (v4.0 — hardened to a hard constraint)** N-FOS is a **single shared database instance**. Both founders are remote clients of one server (self-hosted on a founder-controlled device or private VPS, restricted to the two founders' devices — e.g., a Tailscale mesh). There is **no local-first or multi-copy synchronization architecture** in V1 — this is a hard constraint, not a deployment suggestion, because it is what makes the Two-Check Rule's concurrency guarantee (§7.6) actually meaningful. A synced-replica implementation would silently reintroduce the exact race conditions this architecture exists to prevent.
- **SEC-05** Encryption key custody split so either founder can recover the system.
- **SEC-06** Standard hardening: parameterized queries, input validation, no third-party analytics, dependency audits, rate-limited login with alert to the other founder.
- **SEC-07** New-device login requires MFA and notifies the other founder immediately.

_(MFA-recovery process design, session/device revocation UI, and physical key-escrow logistics are real, worthwhile hardening — tracked in the Development Specification's backlog for a build-time decision, not the architecture, since none of them change the schema or the correctness guarantees above.)_

---

# 25. EXPORT STRATEGY

- **XP-01** One-click accountant pack per fiscal year/quarter: trial balance, ledger detail, VAT summary, asset register, client/vendor aging.
- **XP-02** Standard statements exportable any period.
- **XP-03** Full raw-data export — the anti-lock-in guarantee.
- **XP-04** Every export is a logged event.

---

# 26. REPORTING STRATEGY

**Daily glance:** total money by location (incl. assets) · runway · Client Due / Vendor Due · this month's income vs. expense · each founder's Capital/Profit Share/Loan · Financial Health Score · reconciliation status · budget/goal progress · Timeline · AI Insights.

**Monthly/periodic:** P&L (trend, YoY) · P&L by service line and client · project budget-vs-actual · Founder Equity Statement · Asset Register · reconciliation archive · VAT summary · tax provision tracker · budget vs. actual · goal attainment history · Financial Health trend.

Every report figure traces (AT-05); locked months render identically forever (AR-10 governs later corrections).

---

# 27. COMPANY TIMELINE

## 27.1 What It Is

```
10 Jan  ↓  Maruf invested (Capital)                ৳ 50,000
12 Jan  ↓  Bought Domain                           − ৳ 2,500
15 Jan  ↓  Client Payment received                  ৳ 40,000
16 Jan  ↓  Hosting Renewal                          − ৳ 3,500
20 Jan  ↓  Laptop Purchase → Company Asset          − ৳ 90,000
22 Jan  ↓  Mohiuddin withdrew (Profit)               − ৳ 10,000
25 Jan  ↓  Client Payment received                   ৳ 80,000
```

## 27.2 Design Rules

- **TL-01** A live rendering of the ledger + audit log, never a second data store.
- **TL-02** Plain founder language; Capital events and Profit events are labeled distinctly.
- **TL-03** Each entry shows date, description, amount, money location; taps trace to the ledger.
- **TL-04** Filterable by founder, type, money location, client/project, tag.
- **TL-05** Infinite scroll / lazy-loaded by month.
- **TL-06** Corrections/reversals appear as their own honest entries, never silent rewrites.
- **TL-07** The Timeline is the app's home screen alongside dashboard widgets (§28).
- **TL-08 (v4.0 — critical fix)** Automatic Profit/Loss Allocation sweep postings (§7.3) are **never shown as their own separate line** on the default Timeline. They are folded invisibly into the transaction that triggered them — a founder sees _"Client Payment received — ৳80,000,"_ not that entry plus a second, separate _"Profit Allocation ৳40,000/৳40,000"_ line cluttering the feed. The sweep remains fully traceable via Trace (AT-05) for anyone who wants to see it, but it is never part of the Timeline's default story — the Timeline stays a record of what the founders _did_, not a shadow ledger of every automatic consequence.

---

# 28. UI / UX DESIGN PRINCIPLES

- **UX-01 Reference bar:** Apple, Notion, Linear, Stripe Dashboard.
- **UX-02 Plain language everywhere** — no "ledger," "journal," "debit/credit," "accrual." Founders see "Money In," "Money Out," "My Capital," "My Profit," "What I Actually Own."
- **UX-03 One primary action, always reachable:** _Record Income · Record Expense · Move Money · Buy/Record Asset · Invest Capital · Withdraw Profit · Return Capital._
- **UX-04 Minimal navigation:** Home, Money, Equity, Reports.
- **UX-05 Big numbers, small chrome.**
- **UX-06 Fewest possible clicks:** 2–3 taps from Home.
- **UX-07 Instant feedback** in plain language with the resulting balance.
- **UX-08 Light and dark mode**, both fully considered.
- **UX-09 Mobile-first for capture.**
- **UX-10 No accounting onboarding required** — productive within 5 minutes.
- **UX-11 Customizable dashboard widgets.**

## 28.1 Dashboard Widgets

```
Money Snapshot · Company Timeline · Financial Health Score · Goals Progress ·
Budget Status · Renewals Due · Client Due · Vendor Due ·
Reconciliation Status · AI Insights Feed
```

- **DW-01** Sensible default arrangement; either founder can show/hide or reorder independently.
- **DW-02** No widget introduces new data — every widget is a view over modules already described.

_(Exact screen layouts and component specs are in the Development Specification.)_

---

# 29. BACKUP STRATEGY

- **BK-01** 3-2-1 rule: live system + nightly encrypted snapshot to a second founder-controlled location + weekly encrypted archive to cold/offline storage, retained per the 7-year policy.
- **BK-02** Backups encrypted client-side before leaving the machine.
- **BK-03** Continuous journal archiving enables point-in-time restore.
- **BK-04** Quarterly restore drill into a scratch environment, checked against a trial balance; logged.
- **BK-05** Document vault (including Asset Register documents) backs up alongside the database.
- **BK-06** Restoring from backup requires both founders' confirmation (BR-07) — the single most sensitive operation in the system.

_(Physical/geographic redundancy for the encryption key escrow itself is a real, worthwhile hardening step — tracked in the Development Specification's backlog, since it's an operational decision, not a schema one.)_

---

# 30. FUTURE VERSION ROADMAP

### 30.1 Multi-Entity Structure — Delaware/Singapore holding + Dhaka delivery center, inter-company postings, consolidated group reporting.

### 30.2 Foreign Currency & ERQ — full multi-currency ledger, FX gain/loss, ERQ 35% USD-retention tracking.

### 30.3 USD-Pegged Payroll — dollar-denominated salaries insulating the delivery team from BDT volatility.

### 30.4 VAT & Filing Automation — full VAT ledger, NBR-filing-ready export packages.

### 30.5 International Compliance — SOC 2 Type II, GDPR, HIPAA.

### 30.6 International Banking — wires, Payoneer/Wise, multi-bank cross-border cash management.

### 30.7 International Tax — transfer pricing, treaties, foreign withholding.

### 30.8 Global Payment Gateways — Stripe or equivalent.

### 30.9 Advanced AI Insights — a true ML/LLM-driven layer, layered on top of V1's deterministic engine without replacing its trustworthiness.

### 30.10 Other Deferred Sophistication — founder-equity ratio versioning (V1 is fixed 50/50); 13-week rolling cash forecast (V1 ships 4–6 weeks); venture-studio equity-hybrid accounting; automated bank/gateway import adapters; Xero/QuickBooks/Jira interchange bridges; formal quarterly distribution resolutions with PDF sign-off.

**Migration principle:** none of these require re-architecting V1 — each is an addition layered on a foundation built wide enough to take it.

---

# 31. DATABASE PHILOSOPHY (HIGH LEVEL)

**Engine: PostgreSQL**, self-hosted, encrypted volume, **single shared instance** (§24, SEC-04) — reasoning: real constraint enforcement (the Equity Change Rule and the Two-Check Rule are both trigger-level guarantees, not application-level conventions), serializable transaction support for the concurrency guarantee (§7.6), WAL point-in-time recovery, mature backup tooling.

```
CORE LEDGER — fiscal_periods · accounts (CoA, incl. split 3100/3110/3200/3210) ·
              journal_entries · journal_lines · dimensions
  TRIGGER 1 (Equity Change Rule, BR-24): rejects any journal_line referencing a
      31xx/32xx account unless the parent journal_entry's type ∈ {capital_contribution,
      capital_return, profit_allocation, loss_allocation, formal_equity_adjustment}.
  TRIGGER 2 (Two-Check Rule + no-negative-balance, BR-19, §7.6): rejects any posting
      that would take a Money Location's running balance below zero; runs inside a
      serializable transaction with row-level locks on every account touched, so
      concurrent actions cannot race past this check.
  TRIGGER 3 (Atomic reversal, BR-26): a reversal of a swept transaction always writes
      its equity-reversal line in the same transaction as the reversal itself.

PARTIES & ENGAGEMENTS — clients · vendors · engagements · projects · milestones · rate_card_versions

REVENUE/AR (+ Client Due)     EXPENSE/AP (+ Vendor Due)       MONEY & RECONCILIATION
FOUNDER EQUITY                 ASSETS & SUBSCRIPTIONS          BUDGETS, GOALS & HEALTH
  (as detailed in the Development Specification's schema section)

GOVERNANCE & DOCS — confirmations · audit_events (hash-chain, server-timestamped, AT-07) ·
                    documents · policies · backups_log · export_log

CACHED/DERIVED (not sources of truth — v4.0 clarification) —
  financial_health_snapshots and insights_log are history/trend caches, always
  recomputable fresh from the ledger; nothing ever treats a stale snapshot as
  authoritative over a live recalculation. This is one of the concrete mechanisms
  that keeps "every taka has exactly one financial truth" (§1) true in practice.

TIMELINE — a query/view over journal_entries + audit_events + insights_log, rendered
           in plain language (with automatic sweep postings folded in per TL-08).
           No separate storage.
```

**Integrity mechanics:** journal balance enforced at commit; posted rows immutable at the trigger level; the Equity Change Rule and Two-Check Rule enforced at the trigger level (above); foreign keys everywhere; soft-archive (`archived_at`) instead of delete on every table, universally; all monetary values as exact `NUMERIC`, never floats; audit events written in the same transaction as the action they record; hot-path tables (ledger by account+date, equity events by founder+date, reconciliation matching by money_location+amount+date) are indexed accordingly.

_(Full table-by-table schema, columns, and indexes are specified in the Development Specification.)_

---

# 32. SELF-REVIEW & ARCHITECTURE LOCK

This section is the closing certification requested before Phase 1 authorization. Each check is verified against a specific, named mechanism already defined above — not asserted without support.

**1. No schema redesign should be required after Phase 1.**
The three integrity triggers (§31) — Equity Change Rule, Two-Check Rule, atomic reversal — are designed into the core ledger tables from the start, not bolted on. The Capital/Profit split (3100/3110/3200/3210) is present from §2.4 onward. Every Future Version capability (§30) is additive to fields already reserved (entity_id, currency) rather than requiring new columns on existing tables. **Verified.**

**2. No founder equity calculation can ever become inconsistent.**
Equity moves only via the five triggers in §7.1, enforced at the database trigger level (§31, Trigger 1) — not by convention, so an application bug cannot violate it. The Capital Return cap (§10.1, BR-25) prevents a founder's displayed position from becoming economically wrong even when losses have occurred. The rounding rule (AR-09) removes the only remaining source of silent equity drift (odd-paisa splits). Reversals are atomic with their sweeps (BR-26, Trigger 3), so a correction can never leave equity briefly or permanently wrong. **Verified.**

**3. No transaction can violate accounting integrity.**
Every posting balances at commit (BR-01). No posted record is ever edited, only reversed (BR-02) or archived (§21). The Two-Check Rule (§7.6, Trigger 2) prevents any outflow from a Money Location that doesn't actually hold the money, closing the equity-vs-liquidity gap that was this audit's most important finding. Serializable transactions with row-level locking prevent concurrent actions from racing past these checks. **Verified.**

**4. Every taka always has exactly one financial truth.**
The ledger is the single source of truth (§1); every report, widget, score, and insight is a live derivation of it, never a separately-maintained number (§31's explicit note on `financial_health_snapshots`/`insights_log` being caches, never authoritative). The Money Snapshot's continuous reconciliation guarantee (BR-18) ties recorded net worth to the sum of Money Locations at all times. The Bank Reconciliation Engine (§12) ties recorded reality to the external bank statement monthly, and any gap is a hard stop (§12.2, Balance Mismatch) until resolved or explained. **Verified.**

**All four checks pass.**

> **This architecture is now considered stable enough to become the permanent foundation of the Nimikh Founder Financial Operating System Version 1.**

## ARCHITECTURE LOCKED — v4.0

No further revisions occur under this document. Any future capability expansion is a new major version (V2, V3, …), built as an addition on top of this locked foundation, never as an edit to it.

Phase 1 begins now, per the companion [NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md](NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md).
