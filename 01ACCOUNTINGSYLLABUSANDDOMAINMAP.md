# Document 1 — Accounting Syllabus & Domain Map

**Product:** Nimikh Books (working name) — the generalized, beginner-friendly accounting product evolving out of N-FOS
**Primary domain source:** _Accounting Made Simple: Accounting Explained in 100 Pages or Less_, Mike Piper, Simple Subjects LLC, 2010 (ISBN 978-0-9814542-2-1)
**Status:** v1.0 — domain foundation. This document is the input to Documents 2, 3, 4 and 6.
**Date:** 2026-08-17

---

## 0. How to read this document

### 0.1 Purpose

This is not a book summary. It is an **engineering-grade domain map**: every meaningful accounting concept in the source, converted into an addressable unit of product work. Each concept carries a stable identifier (`AC-nnn`) that Documents 2, 3, 4 and 6 reference by number. Nothing downstream may introduce an accounting concept that does not appear here, and nothing here may be silently dropped downstream.

### 0.2 Copyright posture

The source book is copyrighted. This document and every document derived from it:

- **Paraphrase** concepts in our own words; no passage of the book is reproduced.
- **Do not reuse** the book's worked examples, names, figures, tables, or templates. Every example in our documents and in the product is original. Where the book uses Lisa's house, Maggie's t-shirts, Pam's ice cream store or Corina's eBay books, we use our own scenarios built on Bangladeshi small-business situations.
- Use the book as the **conceptual model and the standard of explanatory simplicity** — not as a content source.
- **Cite** the source by chapter for traceability, never by quotation.

The book's _pedagogy_ is what we are borrowing, and it is not copyrightable: define the thing, show one small concrete case, state the one-line takeaway, move on. That cadence is the product's teaching contract.

### 0.3 Where the source is thin, and what we do about it

The book is a 100-page introduction. It is deliberately incomplete for a production accounting system. Three categories of gap exist, and this document marks each:

| Marker               | Meaning                                                                                                                               | Handling rule                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| **[SOURCE]**         | The concept is explicitly covered in the book.                                                                                        | Implement as described; the book is authoritative for the conceptual model.       |
| **[SOURCE-IMPLIED]** | The book depends on the concept without naming it (e.g. it uses Accounts Receivable extensively but never specifies an aging policy). | Implement using standard accounting practice; document the extension.             |
| **[EXTENSION]**      | Standard accounting or software practice not in the book at all (e.g. multi-currency, bank reconciliation, period locking).           | Implement only where a real product requires it. Must be justified in Document 2. |

Anything marked **[EXTENSION]** must never be presented to the user as if it came from the simplicity contract. Extensions belong behind Accounting Mode or in configuration.

### 0.4 The one structural disagreement with the source, resolved

The book presents accounting as _reading finished statements_ first (Part One) and _how entries are made_ second (Part Two). That is the right order for a **reader**. It is the wrong order for a **system**: a statement cannot exist before the entries that produce it.

Our syllabus therefore inverts the book's ordering — journal entry first, statement last — while preserving the book's ordering in the **product's teaching surface**. A user learning the product sees results before mechanics; the engine builds mechanics before results. This inversion is deliberate and is the single most important structural decision in this document.

The book itself closes on exactly this point: everything ultimately rests on the individual journal entry. Our engine is built that way from the first line of code.

---

## 1. Concept inventory — master index

**200 concepts**, grouped into 17 concept modules.

**Two namespaces, kept distinct.** `CM-nn` below identifies _concept_ modules — how the accounting domain organizes itself. `M01`–`M22` in §5 identifies _product_ modules — how the software organizes itself. These are deliberately different groupings and must never be conflated; an earlier draft used `M-nn` for both, which was a defect.

`AC-nnn` identifiers are permanent and never reused. Two ranges carry lettered sub-identifiers (`AC-167a…AC-167i` and `AC-180a`/`AC-180b`) because those concepts were expanded in place after numbering; ranges below state them explicitly.

| Concept module                           | Range          | Concepts | Source chapters                  |
| ---------------------------------------- | -------------- | -------- | -------------------------------- |
| CM-01 Accounting Foundations             | AC-001…AC-014  | 14       | Intro, Ch. 1, Ch. 10, Conclusion |
| CM-02 The Accounting Equation            | AC-015…AC-022  | 8        | Ch. 1                            |
| CM-03 Accounts & the Chart of Accounts   | AC-023…AC-039  | 17       | Ch. 1, 2, 8                      |
| CM-04 Double Entry — Debits & Credits    | AC-040…AC-055  | 16       | Ch. 8                            |
| CM-05 The Journal                        | AC-056…AC-066  | 11       | Ch. 8, Conclusion                |
| CM-06 The General Ledger & T-Accounts    | AC-067…AC-074  | 8        | Ch. 8                            |
| CM-07 The Trial Balance                  | AC-075…AC-079  | 5        | Ch. 8                            |
| CM-08 Cash vs. Accrual                   | AC-080…AC-093  | 14       | Ch. 9                            |
| CM-09 GAAP Concepts & Assumptions        | AC-094…AC-102  | 9        | Ch. 7, Ch. 10                    |
| CM-10 Receivables & Payables             | AC-103…AC-111  | 9        | Ch. 2, 8, 9                      |
| CM-11 Fixed Assets & Depreciation        | AC-112…AC-126  | 15       | Ch. 11                           |
| CM-12 Intangibles & Amortization         | AC-127…AC-131  | 5        | Ch. 12                           |
| CM-13 Inventory & Cost of Goods Sold     | AC-132…AC-147  | 16       | Ch. 3, Ch. 13                    |
| CM-14 Financial Statements               | AC-148…AC-167i | 28       | Ch. 2, 3, 4, 5                   |
| CM-15 Financial Ratios                   | AC-168…AC-180a | 13       | Ch. 6                            |
| CM-16 Period Close & Equity Roll-forward | AC-180b…AC-189 | 10       | Ch. 4, 8 [SOURCE-IMPLIED]        |
| CM-17 Income Taxes                       | AC-190…AC-191  | 2        | Ch. 2, 5, 6                      |

Every concept below carries five fields:

- **Concept** — the accounting idea, paraphrased.
- **Source** — chapter reference and marker.
- **Product surface** — where it lives in the product (feature / engine rule / report / page / validation / explanation).
- **User input** — what the user types, or `—` if wholly derived.
- **System computes** — what the software determines without being told.

---

## CM-01 — Accounting Foundations

| ID     | Concept                                                                                              | Source                  | Product surface                                                                                    | User input                                 | System computes                            |
| ------ | ---------------------------------------------------------------------------------------------------- | ----------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------ |
| AC-001 | Accounting is the systematic tracking of what a business earns, spends, owns and owes.               | Intro [SOURCE]          | Product positioning; onboarding first screen                                                       | —                                          | —                                          |
| AC-002 | The books, read properly, narrate the business — growth, decline, health, hidden risk.               | Intro [SOURCE]          | Dashboard narrative layer; Insights                                                                | —                                          | Trend and health signals                   |
| AC-003 | Business entity — the business is an economic unit distinct from anything else.                      | Ch. 10 [SOURCE]         | `Business` tenant entity; business setup wizard                                                    | Business name, type, fiscal year, currency | Tenant scoping of every record             |
| AC-004 | Accounting period — activity is cut into reportable spans.                                           | Ch. 2/3 [SOURCE]        | `FiscalPeriod` model; period selector on every report                                              | Fiscal year start month                    | Period boundaries, month/quarter/year grid |
| AC-005 | Point-in-time vs. period-of-time reporting (the photograph/video distinction).                       | Ch. 3 [SOURCE]          | Report headers state which one; Balance Sheet says "as of", Income Statement says "for the period" | Date or date range                         | Which framing applies to the chosen report |
| AC-006 | Transaction — a recordable economic event.                                                           | Ch. 8 [SOURCE]          | `Transaction` (business action) → `JournalEntry`                                                   | The business action + its facts            | The accounting treatment                   |
| AC-007 | Business event vs. accounting entry — the user describes the event; the system produces the entry.   | Ch. 8 [SOURCE-IMPLIED]  | **The product's central mechanic.** Simple Business Mode                                           | "What happened?" answer                    | Complete balanced journal entry            |
| AC-008 | Source document — the receipt, invoice or bill evidencing a transaction.                             | Ch. 10 [SOURCE-IMPLIED] | Documents Vault; attach-proof on every action                                                      | File upload / photo                        | Checksum, link, retention                  |
| AC-009 | Internal users of accounting information (owners, managers).                                         | Conclusion [SOURCE]     | Simple Business Mode; Dashboard                                                                    | —                                          | —                                          |
| AC-010 | External users (lenders, investors, tax authorities, accountants).                                   | Conclusion [SOURCE]     | Accountant Pack export; statement PDFs                                                             | —                                          | —                                          |
| AC-011 | Single-entry bookkeeping — one entry per event; what most people do with a bank register.            | Ch. 8 [SOURCE]          | Explained in learning content as _what we are not doing_; never an operating mode                  | —                                          | —                                          |
| AC-012 | Double-entry bookkeeping — every event recorded in two places.                                       | Ch. 8 [SOURCE]          | Accounting engine core invariant                                                                   | —                                          | Both sides of every entry                  |
| AC-013 | Bookkeeping vs. accounting — recording vs. interpreting.                                             | Intro [SOURCE-IMPLIED]  | Simple Mode = bookkeeping; Insights/Ratios = accounting                                            | —                                          | —                                          |
| AC-014 | Cost/benefit — an accounting rule is worth following only if the accuracy gained exceeds the effort. | Ch. 10, 11 [SOURCE]     | Materiality thresholds; "expense it, don't capitalize it" prompts                                  | Capitalization threshold                   | Which purchases to suggest capitalizing    |

---

## CM-02 — The Accounting Equation

| ID     | Concept                                                                                                           | Source         | Product surface                                                                                      | User input | System computes                               |
| ------ | ----------------------------------------------------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------- | ---------- | --------------------------------------------- |
| AC-015 | **Assets = Liabilities + Owners' Equity**, true at every instant, without exception.                              | Ch. 1 [SOURCE] | Engine invariant `INV-02`; validated continuously; Balance Sheet footer                              | —          | Both sides, and the assertion that they match |
| AC-016 | Rearranged form: **Assets − Liabilities = Owners' Equity** — often the more intuitive reading.                    | Ch. 1 [SOURCE] | "What you'd have left" explainer on the Balance Sheet and Dashboard                                  | —          | Net worth figure                              |
| AC-017 | Assets — everything the business owns.                                                                            | Ch. 1 [SOURCE] | `AccountType.ASSET`; Balance Sheet Assets section                                                    | —          | Total assets                                  |
| AC-018 | Liabilities — everything the business owes to outside parties.                                                    | Ch. 1 [SOURCE] | `AccountType.LIABILITY`                                                                              | —          | Total liabilities                             |
| AC-019 | Owners' equity — the owners' residual interest after all debts.                                                   | Ch. 1 [SOURCE] | `AccountType.EQUITY`                                                                                 | —          | Total equity                                  |
| AC-020 | **Equity is a plug** — it is not independently measured; it is what remains.                                      | Ch. 1 [SOURCE] | Explanation shown when a user asks "where does equity come from?"; equity is never directly editable | —          | —                                             |
| AC-021 | Reciprocity — one party's liability is another party's asset (a loan; a bank balance).                            | Ch. 1 [SOURCE] | Learning content; the framing that makes "my bank credits my account" stop being confusing           | —          | —                                             |
| AC-022 | Equity is the residual, so it changes arithmetically whenever assets and liabilities change by _unequal_ amounts. | Ch. 1 [SOURCE] | Balance Sheet comparative view                                                                       | —          | Period-over-period equity delta               |

> **Correction recorded.** An earlier draft stated that "equity moves when liabilities move against fixed assets, without a separate entry." That over-generalizes the book's homeowner illustration, which works only because the money paying down the mortgage comes from _outside_ the accounting entity. Inside a business ledger, repaying a loan is a debit to Notes Payable and a credit to Cash: assets and liabilities both fall by the same amount and **equity does not move at all**. The corrected wording above is consistent with §3.2 and with INV-17.

---

## CM-03 — Accounts & the Chart of Accounts

| ID     | Concept                                                                                                                                                                                                                                                            | Source                 | Product surface                                                          | User input                  | System computes                                                         |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- | ------------------------------------------------------------------------ | --------------------------- | ----------------------------------------------------------------------- |
| AC-023 | Account — a named bucket that accumulates one kind of value.                                                                                                                                                                                                       | Ch. 8 [SOURCE]         | `Account` model; Chart of Accounts page                                  | Name                        | Code, balance                                                           |
| AC-024 | Chart of Accounts — the complete account list for one business.                                                                                                                                                                                                    | Ch. 8 [SOURCE-IMPLIED] | Chart of Accounts module, per business                                   | Template choice + additions | Full seeded chart                                                       |
| AC-025 | Five account types: Asset, Liability, Equity, Revenue, Expense.                                                                                                                                                                                                    | Ch. 1, 3, 8 [SOURCE]   | `AccountType` enum                                                       | Type on create              | Normal balance, statement placement                                     |
| AC-026 | Account numbering — a numeric scheme grouping accounts by type.                                                                                                                                                                                                    | [SOURCE-IMPLIED]       | Auto-assigned 1xxx–7xxx blocks; user may override in Accounting Mode     | Optional override           | Next free code in the right block                                       |
| AC-027 | Parent accounts and subaccounts — hierarchy for reporting rollup.                                                                                                                                                                                                  | [EXTENSION]            | `Account.parentId`; indented Chart of Accounts and statements            | Parent selection            | Rolled-up totals                                                        |
| AC-028 | Active vs. inactive accounts — retire without deleting.                                                                                                                                                                                                            | [EXTENSION]            | `archivedAt`; archived accounts hidden from pickers, retained in history | Archive action              | Whether archiving is safe (non-zero balance blocks)                     |
| AC-029 | **Normal balance** — the side on which an account type ordinarily carries value.                                                                                                                                                                                   | Ch. 8 [SOURCE]         | Derived from `AccountType`, never stored per account                     | —                           | Debit-normal: Asset, Expense. Credit-normal: Liability, Equity, Revenue |
| AC-030 | Contra account — an account deliberately carrying the opposite of its section's normal balance, offsetting a companion account.                                                                                                                                    | Ch. 11 [SOURCE]        | `Account.isContra` + `contraOfAccountId`                                 | —                           | Net presentation on statements                                          |
| AC-031 | Cash and cash equivalents — bank and cash balances plus near-cash maturing within about three months.                                                                                                                                                              | Ch. 2 [SOURCE]         | "Money Locations" (bank / mobile wallet / cash) mapped to asset accounts | Location name and kind      | Live balance per location                                               |
| AC-032 | Accounts Receivable — amounts customers owe for goods or services already delivered.                                                                                                                                                                               | Ch. 2, 9 [SOURCE]      | AR control account + customer subledger                                  | —                           | Balance, per-customer breakdown                                         |
| AC-033 | Inventory — goods held for sale.                                                                                                                                                                                                                                   | Ch. 2, 13 [SOURCE]     | Inventory asset account + item-level valuation                           | —                           | Quantity and value                                                      |
| AC-034 | Property, Plant & Equipment — long-lived physical assets not readily converted to cash.                                                                                                                                                                            | Ch. 2 [SOURCE]         | Fixed Asset Register                                                     | Asset details               | Cost, accumulated depreciation, book value                              |
| AC-035 | Accounts Payable — amounts owed to suppliers for goods or services already received.                                                                                                                                                                               | Ch. 2, 8 [SOURCE]      | AP control account + vendor subledger                                    | —                           | Balance, per-vendor breakdown                                           |
| AC-036 | Notes Payable — contractual borrowings from lenders.                                                                                                                                                                                                               | Ch. 2 [SOURCE]         | Loan register with current/long-term split                               | Principal, rate, term       | Current portion, interest accrual                                       |
| AC-037 | Contributed capital — amounts the owners put in (common stock in a corporation; owner capital otherwise).                                                                                                                                                          | Ch. 2 [SOURCE]         | Equity accounts per owner                                                | Owner, amount               | Balance                                                                 |
| AC-038 | Retained earnings — cumulative undistributed profit across the life of the business.                                                                                                                                                                               | Ch. 2, 4 [SOURCE]      | System-role account; written only by the close process                   | —                           | Roll-forward                                                            |
| AC-039 | **Semantic account roles** — the engine addresses accounts by role (AR, AP, INVENTORY, COGS, RETAINED_EARNINGS, INCOME_SUMMARY, TAX_PAYABLE, ACCUM_DEPRECIATION…), never by hard-coded number. Roles are jurisdiction-neutral: `TAX_PAYABLE`, never `VAT_PAYABLE`. | [EXTENSION]            | `Account.systemRole` enum; required for every posting rule               | —                           | Role→account resolution per business                                    |

> **AC-039 is the single most important structural concept in this module.** It is what lets one accounting engine serve businesses with different charts of accounts. The existing N-FOS code hard-codes account code strings (`'6900'`, `'2300'`, `'3900'`) inside services; that is the specific defect this concept eliminates.

---

## CM-04 — Double Entry: Debits & Credits

| ID     | Concept                                                                                                                   | Source                                     | Product surface                                                            | User input              | System computes                    |
| ------ | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------- | ----------------------- | ---------------------------------- |
| AC-040 | Every transaction is recorded with at least two entries, keeping the accounting equation intact.                          | Ch. 8 [SOURCE]                             | Engine invariant `INV-01`                                                  | —                       | Both sides                         |
| AC-041 | Debit — the left-hand half of an entry. Not "decrease".                                                                   | Ch. 8 [SOURCE]                             | `JournalLine.debit`; Accounting Mode only                                  | Accounting Mode: amount | Simple Mode: everything            |
| AC-042 | Credit — the right-hand half. Not "increase".                                                                             | Ch. 8 [SOURCE]                             | `JournalLine.credit`                                                       | Accounting Mode: amount | Simple Mode: everything            |
| AC-043 | **Debit increases** assets and expenses; **debit decreases** liabilities, equity and revenue.                             | Ch. 8 [SOURCE]                             | Posting rules table; balance sign convention                               | —                       | Direction for every generated line |
| AC-044 | **Credit increases** liabilities, equity and revenue; **credit decreases** assets and expenses.                           | Ch. 8 [SOURCE]                             | Same                                                                       | —                       | Same                               |
| AC-045 | Mnemonic: debit = left side of the equation, credit = right side.                                                         | Ch. 8 [SOURCE]                             | Learning content; the T-account visual                                     | —                       | —                                  |
| AC-046 | Revenue is credited because revenue increases equity.                                                                     | Ch. 8 [SOURCE]                             | Posting rules; explanation panel                                           | —                       | —                                  |
| AC-047 | Expense is debited because expense decreases equity.                                                                      | Ch. 8 [SOURCE]                             | Posting rules; explanation panel                                           | —                       | —                                  |
| AC-048 | Total debits must equal total credits within every entry.                                                                 | Ch. 8 [SOURCE]                             | Engine invariant `INV-01`; DB constraint trigger                           | —                       | Balance check at commit            |
| AC-049 | A transaction may affect only one side of the equation (asset↔asset) with net zero change.                                | Ch. 8 [SOURCE]                             | Transfer action; asset purchase for cash                                   | —                       | —                                  |
| AC-050 | A transaction may increase both sides simultaneously (asset acquired with debt).                                          | Ch. 8 [SOURCE]                             | Asset-on-credit action; loan drawdown                                      | —                       | —                                  |
| AC-051 | One economic event may require more than one journal entry (e.g. a sale of goods: the revenue entry and the cost entry).  | Ch. 8 [SOURCE]                             | Compound/linked entries; `Transaction` groups its `JournalEntry` set       | —                       | Which entries an action generates  |
| AC-052 | Journal entry presentation convention: debit line first, credit line indented beneath.                                    | Ch. 8 [SOURCE]                             | Accounting Mode entry viewer and PDF                                       | —                       | Layout                             |
| AC-053 | Notation: DR / CR abbreviations, frequently omitted in favour of indentation alone.                                       | Ch. 8 [SOURCE]                             | Display preference toggle                                                  | Preference              | —                                  |
| AC-054 | Abnormal balance — an account carrying the side opposite its normal balance, which is a signal, not necessarily an error. | Ch. 8 [SOURCE-IMPLIED]                     | Trial Balance and account pages flag abnormal balances with an explanation | —                       | Detection + plain-language reason  |
| AC-055 | **Inference of treatment from intent** — the software derives debits and credits from the described business action.      | [EXTENSION, faithful to the book's spirit] | Transaction Engine posting-rule catalogue                                  | The action              | The complete entry                 |

---

## CM-05 — The Journal

| ID     | Concept                                                                                              | Source                                         | Product surface                                                | User input               | System computes                        |
| ------ | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------- | -------------------------------------------------------------- | ------------------------ | -------------------------------------- |
| AC-056 | Journal entry — the paired debit(s) and credit(s) recording one event.                               | Ch. 8 [SOURCE]                                 | `JournalEntry` + `JournalLine`                                 | —                        | —                                      |
| AC-057 | Entry date — the date the event is economically effective.                                           | [SOURCE-IMPLIED]                               | `entryDate`, distinct from record-creation time                | Date (defaults to today) | Period assignment                      |
| AC-058 | Entry description / memo — why this entry exists.                                                    | Ch. 8 [SOURCE-IMPLIED]                         | `description`; shown in plain language on the Timeline         | Free text                | Auto-generated default from the action |
| AC-059 | Reference number — a durable, gap-free identifier for the entry.                                     | [EXTENSION]                                    | `JE-YYYY-NNNNNN`, assigned by the database                     | —                        | Sequence, atomically                   |
| AC-060 | Entry line — one account, one direction, one amount.                                                 | Ch. 8 [SOURCE]                                 | `JournalLine`                                                  | Accounting Mode only     | Simple Mode                            |
| AC-061 | Supporting information — attachments, links to the customer/vendor/item, tags, dimensions.           | [SOURCE-IMPLIED]                               | Document links, subledger links, tag join                      | Attachments, tags        | Links                                  |
| AC-062 | Compound entry — more than two lines in a single balanced entry.                                     | Ch. 11 [SOURCE] (the disposal-with-gain entry) | Supported by the engine and by Accounting Mode                 | Lines                    | Balance validation                     |
| AC-063 | **Immutability** — a posted entry is never edited or deleted.                                        | [EXTENSION, but a hard requirement]            | Database triggers forbid UPDATE and DELETE                     | —                        | Rejection                              |
| AC-064 | **Reversal** — the correction mechanism: post an equal, opposite entry rather than altering history. | Ch. 8 [SOURCE-IMPLIED]                         | Reverse action; original and reversal permanently cross-linked | Reason                   | Mirrored lines                         |
| AC-065 | Deletion controls — nothing is destroyed; records are archived and remain auditable.                 | [EXTENSION]                                    | Soft delete everywhere                                         | Archive action           | —                                      |
| AC-066 | Audit history — who did what, when, from what device, with what evidence.                            | [EXTENSION]                                    | Hash-chained audit event log                                   | —                        | Chain, sequence, hashes                |

---

## CM-06 — The General Ledger & T-Accounts

| ID     | Concept                                                                                                  | Source                                        | Product surface                                          | User input                | System computes            |
| ------ | -------------------------------------------------------------------------------------------------------- | --------------------------------------------- | -------------------------------------------------------- | ------------------------- | -------------------------- |
| AC-067 | General ledger — the complete collection of a business's journal entries; the source of every statement. | Ch. 8 [SOURCE]                                | Ledger module; every report derives from it              | —                         | Everything                 |
| AC-068 | The ledger is the most important financial record a business has.                                        | Ch. 8, Conclusion [SOURCE]                    | Backup, verification and audit posture reflect this      | —                         | —                          |
| AC-069 | T-account — the single-account view showing debits left, credits right.                                  | Ch. 8 [SOURCE]                                | T-Account visual on every account page (Accounting Mode) | Account, date range       | Both columns, totals       |
| AC-070 | Opening balance — the account's balance carried into the period.                                         | Ch. 8 [SOURCE]                                | Ledger and T-account header                              | Opening balances at setup | Carry-forward thereafter   |
| AC-071 | Closing balance — the balance at period end.                                                             | Ch. 8 [SOURCE]                                | Ledger and T-account footer                              | —                         | Opening ± movements        |
| AC-072 | Running balance — the balance after each successive entry.                                               | [SOURCE-IMPLIED]                              | Account ledger table column                              | —                         | Cumulative                 |
| AC-073 | Account movement for a period — total debits and total credits within a date range.                      | Ch. 8 [SOURCE]                                | Ledger filters; the basis of the Income Statement        | Date range                | Period debit/credit totals |
| AC-074 | Balances are **derived**, never stored — recomputed from the ledger on every read.                       | [EXTENSION, inherited from N-FOS and correct] | No balance columns in the schema                         | —                         | On-demand aggregation      |

---

## CM-07 — The Trial Balance

| ID     | Concept                                                                                                                                                                  | Source           | Product surface                                                            | User input | System computes               |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------- | -------------------------------------------------------------------------- | ---------- | ----------------------------- |
| AC-075 | Trial balance — a list of every ledger account's balance at a point in time.                                                                                             | Ch. 8 [SOURCE]   | Trial Balance report                                                       | As-of date | Every account balance         |
| AC-076 | Its purpose is to confirm total debits equal total credits.                                                                                                              | Ch. 8 [SOURCE]   | Report footer with an explicit balanced/not-balanced verdict               | —          | Totals and the verdict        |
| AC-077 | It is prepared before the primary financial statements.                                                                                                                  | Ch. 8 [SOURCE]   | Position in the Period Close checklist                                     | —          | Checklist gating              |
| AC-078 | **It is an imperfect check** — it cannot detect an entry posted to the wrong account, a wholly omitted entry, or a duplicated entry, because none of those unbalance it. | Ch. 8 [SOURCE]   | Stated plainly on the report; drives the complementary Verification Engine | —          | Additional independent checks |
| AC-079 | Adjusted trial balance — the trial balance after adjusting entries are posted.                                                                                           | [SOURCE-IMPLIED] | Trial Balance report has an Unadjusted / Adjusted toggle                   | Toggle     | Both versions                 |

---

## CM-08 — Cash vs. Accrual

| ID     | Concept                                                                                                                                                     | Source         | Product surface                                                                           | User input               | System computes               |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------- | ------------------------ | ----------------------------- |
| AC-080 | **Cash method** — revenue recorded when money is received; expense recorded when money is paid.                                                             | Ch. 9 [SOURCE] | Cash-basis reporting view                                                                 | Method preference        | Cash-basis restatement        |
| AC-081 | The cash method is straightforward and intuitive.                                                                                                           | Ch. 9 [SOURCE] | Default reporting view for micro-businesses                                               | —                        | —                             |
| AC-082 | Its flaw: it distorts economic reality when cash timing diverges from activity timing (a prepaid quarter makes one month look terrible and two look great). | Ch. 9 [SOURCE] | Side-by-side cash/accrual comparison; the moment the product teaches _why_ accrual exists | —                        | Both views of the same period |
| AC-083 | **Accrual method** — revenue recorded when earned, expense recorded when incurred, regardless of cash.                                                      | Ch. 9 [SOURCE] | The general ledger's native basis                                                         | —                        | All entries                   |
| AC-084 | Accrual is required for GAAP conformity.                                                                                                                    | Ch. 9 [SOURCE] | Explanation surfaced when a user selects a reporting basis                                | —                        | —                             |
| AC-085 | Accounts Receivable exists **because of** accrual — it is the bookkeeping consequence of earning before collecting.                                         | Ch. 9 [SOURCE] | The explanation attached to the AR account and to every credit sale                       | —                        | —                             |
| AC-086 | Accounts Payable exists because of accrual, symmetrically.                                                                                                  | Ch. 9 [SOURCE] | Same, for bills                                                                           | —                        | —                             |
| AC-087 | **Accrued expense** — an expense recognized before it is paid; creates a payable.                                                                           | Ch. 9 [SOURCE] | Adjusting-entry type; recurring accrual templates                                         | Amount, category, period | Entry + reversal on payment   |
| AC-088 | **Accrued revenue** — revenue earned before it is billed or collected.                                                                                      | Ch. 9 [SOURCE] | Adjusting-entry type                                                                      | Amount, category, period | Entry                         |
| AC-089 | Interest accrues over the life of a loan, not all at repayment.                                                                                             | Ch. 9 [SOURCE] | Loan register; monthly interest accrual schedule                                          | Principal, rate, term    | Per-period interest entry     |
| AC-090 | **Prepaid expense** — cash paid before benefit received; an _asset_ that is consumed into expense over time.                                                | Ch. 9 [SOURCE] | Prepaid register + amortization schedule                                                  | Amount, coverage period  | Per-period release entry      |
| AC-091 | **Unearned (deferred) revenue** — cash received before delivery; a _liability_ recognized into revenue as delivered.                                        | Ch. 9 [SOURCE] | Deferred revenue register + recognition schedule                                          | Amount, coverage period  | Per-period recognition entry  |
| AC-092 | Prepaid and unearned are mirror images across two parties in the same arrangement.                                                                          | Ch. 9 [SOURCE] | Learning content pairing the two                                                          | —                        | —                             |
| AC-093 | A payable created by an accrual nets to zero once settled; its only job is to make the period-end statements truthful.                                      | Ch. 9 [SOURCE] | Explanation shown on accrual reversal                                                     | —                        | —                             |

---

## CM-09 — GAAP Concepts & Assumptions

| ID     | Concept                                                                                                                                                        | Source          | Product surface                                                                                  | User input       | System computes      |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------ | ---------------- | -------------------- |
| AC-094 | GAAP — the framework of accounting rules under which statements are prepared, so that different companies' statements are comparable.                          | Ch. 7 [SOURCE]  | Learning content; conformance notes on statements                                                | —                | —                    |
| AC-095 | Publicly traded companies must follow GAAP; many private companies follow it voluntarily because that is how accountants are trained.                          | Ch. 7 [SOURCE]  | Onboarding explanation of why the product books on accrual                                       | —                | —                    |
| AC-096 | Government entities follow a separate GAAP framework producing different statements.                                                                           | Ch. 7 [SOURCE]  | Out of scope; noted as a non-goal                                                                | —                | —                    |
| AC-097 | **Historical cost** — assets are carried at what was paid, because it is objective; market value is not used.                                                  | Ch. 10 [SOURCE] | Asset register carries cost; no revaluation                                                      | Purchase price   | Book value from cost |
| AC-098 | **Materiality** — an error matters if correcting it would change a reader's decision.                                                                          | Ch. 10 [SOURCE] | Materiality threshold policy; drives capitalize-vs-expense prompts and reconciliation tolerances | Threshold amount | Which items to flag  |
| AC-099 | **Monetary unit assumption** — currency is treated as a stable measuring stick, inflation notwithstanding, because adjusting would cost more than it is worth. | Ch. 10 [SOURCE] | No inflation adjustment; one functional currency per business                                    | Currency         | —                    |
| AC-100 | **Entity assumption** — the business is separate from its owners; owner↔business money movements must be recorded as real transactions.                        | Ch. 10 [SOURCE] | Owner Contribution / Owner Draw actions; the "don't mix personal and business money" guidance    | Owner, amount    | Equity entry         |
| AC-101 | **Matching principle** — expenses are recorded in the same period as the revenue they helped produce.                                                          | Ch. 10 [SOURCE] | Drives accrual entries, depreciation, and COGS-at-sale                                           | —                | Period placement     |
| AC-102 | Matching is why a multi-period asset is spread over its life rather than expensed at once.                                                                     | Ch. 10 [SOURCE] | Explanation attached to depreciation                                                             | —                | —                    |

---

## CM-10 — Receivables & Payables

| ID     | Concept                                                                                             | Source            | Product surface                                                            | User input                       | System computes                                    |
| ------ | --------------------------------------------------------------------------------------------------- | ----------------- | -------------------------------------------------------------------------- | -------------------------------- | -------------------------------------------------- |
| AC-103 | Customer record — the party who owes the business money.                                            | [SOURCE-IMPLIED]  | Customers module                                                           | Contact details, terms           | Balance, history                                   |
| AC-104 | Credit sale — goods or services delivered now, paid later.                                          | Ch. 9 [SOURCE]    | "I sold something (they'll pay later)" action                              | Customer, amount, category, date | Debit AR / credit Revenue                          |
| AC-105 | Invoice — the document that bills a customer and creates the receivable.                            | [SOURCE-IMPLIED]  | Invoicing module with numbering, terms, line items, tax                    | Lines, dates, terms              | Number, due date, totals, tax                      |
| AC-106 | Customer payment — collection reduces the receivable and increases cash; it is **not** new revenue. | Ch. 9 [SOURCE]    | "A customer paid me" action; the explanation that this is not income twice | Amount, money location, date     | Debit Cash / credit AR; allocation across invoices |
| AC-107 | Outstanding balance — what a customer still owes.                                                   | [SOURCE-IMPLIED]  | Customer page; AR aging report                                             | —                                | Invoiced − received                                |
| AC-108 | **Aging** — bucketing receivables (and payables) by how overdue they are.                           | [SOURCE-IMPLIED]  | AR/AP Aging reports: Current, 1–30, 31–60, 61–90, 90+                      | As-of date                       | Buckets per party                                  |
| AC-109 | Bad debt — a receivable judged uncollectible and written off.                                       | [SOURCE-IMPLIED]  | Write-off action; Bad Debt Expense                                         | Invoice, reason                  | Debit Bad Debt Expense / credit AR                 |
| AC-110 | Vendor record and bill — the payable mirror of customer and invoice.                                | Ch. 8, 9 [SOURCE] | Vendors and Bills modules                                                  | Vendor, amount, category, dates  | Debit Expense (or Inventory/Asset) / credit AP     |
| AC-111 | Vendor payment — settling a bill reduces the payable and cash; it is **not** a new expense.         | Ch. 8 [SOURCE]    | "I paid a supplier" action, with that explanation                          | Amount, money location, date     | Debit AP / credit Cash                             |

---

## CM-11 — Fixed Assets & Depreciation

| ID     | Concept                                                                                                                                                                          | Source              | Product surface                                               | User input                              | System computes                     |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------- | --------------------------------------- | ----------------------------------- |
| AC-112 | An asset expected to last beyond one year is capitalized, not expensed.                                                                                                          | Ch. 10, 11 [SOURCE] | Capitalize-or-expense decision helper at purchase time        | Purchase details                        | Recommendation vs. threshold        |
| AC-113 | Depreciation — spreading an asset's cost across the periods that benefit from it.                                                                                                | Ch. 11 [SOURCE]     | Depreciation engine                                           | —                                       | Per-period expense                  |
| AC-114 | **Straight-line depreciation** — equal expense each period across the useful life.                                                                                               | Ch. 11 [SOURCE]     | Default method                                                | Cost, life, salvage, in-service date    | Schedule                            |
| AC-115 | Useful life — how long the asset is expected to serve the business.                                                                                                              | Ch. 11 [SOURCE]     | Asset field, with sensible defaults by category               | Years or months                         | Period count                        |
| AC-116 | **Salvage (residual) value** — expected worth at the end of the planned holding period.                                                                                          | Ch. 11 [SOURCE]     | Asset field, default zero                                     | Amount                                  | Depreciable base                    |
| AC-117 | **Depreciable cost = cost − salvage value.**                                                                                                                                     | Ch. 11 [SOURCE]     | Displayed on the schedule                                     | —                                       | Computed                            |
| AC-118 | **Accumulated Depreciation** — a contra-asset account accumulating all depreciation charged against an asset.                                                                    | Ch. 11 [SOURCE]     | Contra account per asset class                                | —                                       | Running total                       |
| AC-119 | Depreciation is credited to Accumulated Depreciation, never directly to the asset, so that original cost and total depreciation both stay visible.                               | Ch. 11 [SOURCE]     | Posting rule; explained on the asset page                     | —                                       | Entry                               |
| AC-120 | **Net book value = cost − accumulated depreciation.**                                                                                                                            | Ch. 11 [SOURCE]     | Asset page; Balance Sheet net presentation                    | —                                       | Computed                            |
| AC-121 | On disposal, the asset's cost and its accumulated depreciation are both removed from the books.                                                                                  | Ch. 11 [SOURCE]     | Disposal action                                               | Disposal date, proceeds                 | Both write-off lines                |
| AC-122 | **Gain on sale** — proceeds exceed net book value; behaves like revenue (credit balance, increases equity).                                                                      | Ch. 11 [SOURCE]     | Gain on Disposal account                                      | —                                       | Computed and posted                 |
| AC-123 | **Loss on sale** — proceeds fall short of net book value; behaves like an expense (debit balance, decreases equity).                                                             | Ch. 11 [SOURCE]     | Loss on Disposal account                                      | —                                       | Computed and posted                 |
| AC-124 | Determining gain vs. loss is mechanical: whichever side is needed to make the disposal entry balance.                                                                            | Ch. 11 [SOURCE]     | Engine derives it; shown as the "why" on the disposal preview | —                                       | Direction and amount                |
| AC-125 | **Double declining balance** — apply twice the straight-line rate to the _remaining_ book value each period, with a final-period true-up so book value lands exactly on salvage. | Ch. 11 [SOURCE]     | Method option                                                 | Method choice                           | Full schedule including the true-up |
| AC-126 | **Units of production** — depreciate by usage rather than by time: cost per unit × units produced in the period.                                                                 | Ch. 11 [SOURCE]     | Method option                                                 | Total expected units; units this period | Per-period expense                  |

> Also from Ch. 11: **immaterial purchases are expensed immediately** rather than depreciated, because the accuracy gained is not worth the recurring effort. Captured as AC-014 and enforced via the materiality threshold in AC-098.

---

## CM-12 — Intangibles & Amortization

| ID     | Concept                                                                                                        | Source          | Product surface                                                | User input                       | System computes                           |
| ------ | -------------------------------------------------------------------------------------------------------------- | --------------- | -------------------------------------------------------------- | -------------------------------- | ----------------------------------------- |
| AC-127 | Intangible asset — a real, identifiable asset that is not a physical object (patents, copyrights, trademarks). | Ch. 12 [SOURCE] | Asset register, `assetClass = INTANGIBLE`                      | Type, cost                       | —                                         |
| AC-128 | Amortization — the intangible analogue of depreciation.                                                        | Ch. 12 [SOURCE] | Same engine, different account roles and default method        | —                                | Schedule                                  |
| AC-129 | Intangibles are generally amortized straight-line.                                                             | Ch. 12 [SOURCE] | Forced default for intangibles                                 | —                                | Schedule                                  |
| AC-130 | **Legal life vs. expected useful life** — amortize over the _shorter_ of the two.                              | Ch. 12 [SOURCE] | Both fields captured; the engine picks the shorter and says so | Legal life, expected useful life | Which one governs, and the resulting term |
| AC-131 | Accumulated Amortization — the contra account mirroring Accumulated Depreciation.                              | Ch. 12 [SOURCE] | Contra account                                                 | —                                | Running total                             |

---

## CM-13 — Inventory & Cost of Goods Sold

| ID     | Concept                                                                                                                                                                                  | Source             | Product surface                                                                 | User input                   | System computes                            |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------- | ---------------------------- | ------------------------------------------ |
| AC-132 | Inventory — goods held for sale, carried as an asset until sold.                                                                                                                         | Ch. 2, 13 [SOURCE] | Products & Inventory module                                                     | Item, quantity, cost         | Value on hand                              |
| AC-133 | **Cost of Goods Sold** — what the business paid for the goods it actually sold in the period.                                                                                            | Ch. 3, 13 [SOURCE] | COGS engine; Income Statement line                                              | —                            | Per-sale or per-period                     |
| AC-134 | **Gross Profit = Revenue − COGS.**                                                                                                                                                       | Ch. 3 [SOURCE]     | Income Statement subtotal                                                       | —                            | Computed                                   |
| AC-135 | A service business with no goods has no COGS; its gross profit equals its revenue.                                                                                                       | Ch. 3 [SOURCE]     | Business-type setup hides inventory and COGS entirely for service businesses    | Business type                | Which sections appear                      |
| AC-136 | **Perpetual inventory** — quantity and cost updated continuously, item by item, at every purchase and sale.                                                                              | Ch. 13 [SOURCE]    | Perpetual mode; live stock and live COGS                                        | Item movements               | Running quantity, value, COGS at each sale |
| AC-137 | Perpetual's advantages: you always know what you hold, and COGS is precise (it is the literal sum of the costs of the items sold).                                                       | Ch. 13 [SOURCE]    | Stock-on-hand views; reorder signals                                            | —                            | —                                          |
| AC-138 | Perpetual's disadvantage: it costs more to operate.                                                                                                                                      | Ch. 13 [SOURCE]    | Method-choice guidance at setup                                                 | —                            | —                                          |
| AC-139 | **Periodic inventory** — counted at intervals; between counts, the on-hand figure is unknown.                                                                                            | Ch. 13 [SOURCE]    | Periodic mode; count workflow                                                   | Physical count values        | Period-end COGS                            |
| AC-140 | Periodic's second drawback: no item-level tracking, so a cost-flow assumption is unavoidable.                                                                                            | Ch. 13 [SOURCE]    | Costing-method choice is mandatory in periodic mode                             | Method                       | —                                          |
| AC-141 | **Periodic COGS = Beginning Inventory + Purchases − Ending Inventory.**                                                                                                                  | Ch. 13 [SOURCE]    | COGS worksheet with the equation shown term by term                             | Beginning, purchases, ending | COGS                                       |
| AC-142 | Goods Available for Sale = Beginning Inventory + Purchases — the intermediate term that makes the equation legible.                                                                      | Ch. 13 [SOURCE]    | Shown as an explicit subtotal                                                   | —                            | Computed                                   |
| AC-143 | The periodic equation silently absorbs shrinkage: theft and loss are indistinguishable from sales, because missing goods are assumed sold.                                               | Ch. 13 [SOURCE]    | Stated on the report; a shrinkage-estimate line is offered in perpetual mode    | —                            | Perpetual: expected vs. counted variance   |
| AC-144 | **FIFO** — assume the oldest units are sold first.                                                                                                                                       | Ch. 13 [SOURCE]    | Costing method; layer consumption oldest-first                                  | Method                       | COGS, ending inventory, remaining layers   |
| AC-145 | **LIFO** — assume the newest units are sold first.                                                                                                                                       | Ch. 13 [SOURCE]    | Costing method; layer consumption newest-first                                  | Method                       | Same                                       |
| AC-146 | **Average cost** — one average cost per unit for the period, applied to both COGS and ending inventory. Average cost/unit = Cost of Goods Available for Sale ÷ Units Available for Sale. | Ch. 13 [SOURCE]    | Costing method (weighted average; moving average in perpetual mode)             | Method                       | Average, COGS, ending inventory            |
| AC-147 | The chosen method changes **both** COGS and the ending inventory balance — the same physical facts produce different reported profit and different reported assets.                      | Ch. 13 [SOURCE]    | Method-comparison preview at setup; method change is a controlled, logged event | —                            | Side-by-side outcomes                      |

> **Specific identification** — costing each individual unit at its own actual cost — is not discussed in the book but is the natural mode for serialized goods and is the exact behaviour perpetual inventory produces when every unit is uniquely identified. Included as **[EXTENSION]** under AC-136, not as a separate concept, and offered only for serialized items.
>
> **Note on LIFO:** the book presents FIFO, LIFO and average cost as equally permissible. That is true under US GAAP; **LIFO is prohibited under IFRS**, which is what Bangladesh follows. The product therefore implements LIFO (the source covers it), but the setup wizard warns when LIFO is selected in an IFRS jurisdiction. This is a _conflict between the source and the deployment reality_, resolved in favour of implementing-with-warning, and is recorded as a conflict in Document 2 §11.

---

## CM-14 — Financial Statements

### CM-14.1 Balance Sheet

| ID     | Concept                                                                                                                                                                                         | Source         | Product surface                                                   | User input                         | System computes           |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------- | ---------------------------------- | ------------------------- |
| AC-148 | Balance Sheet — financial position at a single point in time; a formal presentation of the accounting equation.                                                                                 | Ch. 2 [SOURCE] | Balance Sheet report                                              | As-of date                         | Every figure              |
| AC-149 | Its three sections are Assets, Liabilities, and Owners' Equity, and the two sides must agree.                                                                                                   | Ch. 2 [SOURCE] | Report structure; equation assertion in the footer                | —                                  | Both totals + verdict     |
| AC-150 | **Current asset** — expected to convert to cash within twelve months (typically cash, receivables, inventory).                                                                                  | Ch. 2 [SOURCE] | `Account.liquidityClass`; Current Assets section                  | Classification (defaulted by type) | Section totals            |
| AC-151 | **Non-current (long-term) asset** — everything else, by default.                                                                                                                                | Ch. 2 [SOURCE] | Non-current Assets section                                        | —                                  | —                         |
| AC-152 | **Current liability** — due within twelve months (typically payables).                                                                                                                          | Ch. 2 [SOURCE] | Current Liabilities section                                       | —                                  | —                         |
| AC-153 | **Long-term liability** — everything else.                                                                                                                                                      | Ch. 2 [SOURCE] | Long-term Liabilities section                                     | —                                  | —                         |
| AC-154 | A term loan is **split**: the next twelve months of principal is a current liability, the remainder long-term.                                                                                  | Ch. 2 [SOURCE] | Loan register computes and posts the split at each reporting date | Repayment schedule                 | Current portion           |
| AC-155 | Comparative (two-period) balance sheets let a reader see how position changed.                                                                                                                  | Ch. 2 [SOURCE] | Comparative column + variance column                              | Comparison date                    | Deltas                    |
| AC-156 | Reading the movement: rising assets with falling debt is healthy; a sharp rise in receivables may mean either collection trouble or simply more sales — the statement alone does not say which. | Ch. 2 [SOURCE] | Insight cards that state both readings rather than asserting one  | —                                  | Detection of the movement |

### CM-14.2 Income Statement

| ID     | Concept                                                                                                                                                                                             | Source                                                                                                                                                                                                                                                | Product surface                                                                                                                              | User input     | System computes |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | --------------- |
| AC-157 | Income Statement (P&L) — performance across a period of time.                                                                                                                                       | Ch. 3 [SOURCE]                                                                                                                                                                                                                                        | Income Statement report                                                                                                                      | Date range     | Every figure    |
| AC-158 | Structure: Revenue, then Cost of Goods Sold, then Gross Profit, then expenses, then Net Income.                                                                                                     | Ch. 3 [SOURCE]                                                                                                                                                                                                                                        | Report layout                                                                                                                                | —              | Subtotals       |
| AC-159 | **Operating expenses** — costs of normal operations, expected to recur.                                                                                                                             | Ch. 3 [SOURCE]                                                                                                                                                                                                                                        | `Account.expenseClass = OPERATING`                                                                                                           | Classification | Section total   |
| AC-160 | **Operating Income = Gross Profit − Operating Expenses.**                                                                                                                                           | Ch. 3 [SOURCE]                                                                                                                                                                                                                                        | Subtotal                                                                                                                                     | —              | Computed        |
| AC-161 | **Non-operating items** — unrelated to normal operations and unlikely to recur (a lawsuit settlement is the classic case).                                                                          | Ch. 3 [SOURCE]                                                                                                                                                                                                                                        | `expenseClass = NON_OPERATING`; Other Income / Other Expense sections                                                                        | Classification | Section totals  |
| AC-162 | **Net Income = Operating Income + Other Income − Other Expenses − Income Tax Expense.**                                                                                                             | Ch. 3 [SOURCE-IMPLIED] — the book states net income as operating income minus non-operating expenses; other income and the tax line are our additions, required by the book's own statements (Ch. 5 shows taxes paid, Ch. 6 shows income tax payable) | Bottom line                                                                                                                                  | —              | Computed        |
| AC-163 | Operating income is arguably the better predictor of future performance — which is precisely why the classification is open to manipulation, and why which figure is "better" is genuinely debated. | Ch. 3 [SOURCE]                                                                                                                                                                                                                                        | Reclassification between operating and non-operating is logged in the audit trail; the report explains the distinction without taking a side | —              | —               |

### CM-14.3 Statement of Retained Earnings / Owner's Equity

| ID     | Concept                                                                                                                                                                                                                                                | Source         | Product surface                                                                                                            | User input    | System computes |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------- | --------------- |
| AC-164 | Statement of Retained Earnings — the roll-forward: **Beginning Retained Earnings + Net Income − Distributions = Ending Retained Earnings.**                                                                                                            | Ch. 4 [SOURCE] | Equity statement report                                                                                                    | Period        | Every line      |
| AC-165 | It is the **bridge** between the Income Statement and the Balance Sheet: it consumes net income and produces the equity figure the Balance Sheet needs.                                                                                                | Ch. 4 [SOURCE] | Explicit navigation between the three statements showing the flow                                                          | —             | —               |
| AC-166 | **Distributions to owners are not an expense** — they are a distribution of profit, so they never appear on the Income Statement. And retained earnings is **not cash**: undistributed profit is usually already reinvested in inventory or equipment. | Ch. 4 [SOURCE] | Owner Draw / Dividend action is structurally barred from expense accounts; both explanations shown on the equity statement | Amount, owner | Entry           |

### CM-14.4 Cash Flow Statement

| ID      | Concept                                                                                                                                    | Source                                        | Product surface                                                   | User input     | System computes                     |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------- | ----------------------------------------------------------------- | -------------- | ----------------------------------- |
| AC-167a | Cash Flow Statement — cash inflows and outflows over a period.                                                                             | Ch. 5 [SOURCE]                                | Cash Flow report                                                  | Date range     | Every figure                        |
| AC-167b | It differs from the Income Statement in **timing** — a September sale collected in October is September revenue but October cash.          | Ch. 5 [SOURCE]                                | Side-by-side reconciliation of profit to cash                     | —              | The bridge                          |
| AC-167c | It also differs in **coverage** — it includes transactions the Income Statement never sees, such as loan proceeds and owner distributions. | Ch. 5 [SOURCE]                                | Explanation in the report                                         | —              | —                                   |
| AC-167d | **Operating activities** — cash from normal operations: collections from customers, payments to suppliers and employees, tax payments.     | Ch. 5 [SOURCE]                                | Section 1; `cashFlowClass = OPERATING`                            | Classification | Section total                       |
| AC-167e | **Investing activities** — buying and selling long-term assets and financial securities.                                                   | Ch. 5 [SOURCE, with one deliberate deviation] | Section 2                                                         | Classification | Section total                       |
| AC-167f | **Financing activities** — transactions with owners and lenders: capital raised, loans drawn and repaid, distributions paid.               | Ch. 5 [SOURCE]                                | Section 3                                                         | Classification | Section total                       |
| AC-167g | Net change in cash, plus beginning and ending cash, closes the statement.                                                                  | Ch. 5 [SOURCE-IMPLIED]                        | Report footer, reconciled against the sum of all money locations  | —              | All three, with a tie-out assertion |
| AC-167h | **Direct presentation** — actual cash receipt and payment categories, which is the form the source uses.                                   | Ch. 5 [SOURCE]                                | **Default view**, because it is the one a non-accountant can read | —              | Classified cash movements           |
| AC-167i | **Indirect presentation** — start from net income and adjust for non-cash items and working-capital changes.                               | [EXTENSION]                                   | Accounting Mode view, for accountants and lenders                 | —              | Reconciling adjustments             |

> **Decision recorded (presentation):** the source's example uses the direct method. We implement direct as the default beginner view _and_ indirect for the accountant view, generating both from the same classified ledger data. Neither is hand-maintained.
>
> **Decision recorded (interest and dividends received):** the source places interest and dividends received from investments under _investing_ activities. Under US GAAP they are **operating** cash flows, and IFRS requires a stated policy election. We default `INTEREST_INCOME` and dividend income to **operating**, and the classification remains per-account and overridable. This is a deliberate deviation from the source, recorded as conflict C-09 in §7.

### CM-17 — Income Taxes

The source does not devote a chapter to tax, but its own statements carry it: the Chapter 6 balance sheet shows an Income Tax Payable balance that is the majority of that company's liabilities and is load-bearing in its current-ratio example, and the Chapter 5 cash flow statement shows income taxes paid as an operating item. The product therefore needs a _place_ for tax on both statements, even though tax _computation_ belongs to a jurisdiction module (§5 M22).

| ID     | Concept                                                                                                                                                     | Source                   | Product surface                                       | User input                            | System computes                     |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ----------------------------------------------------- | ------------------------------------- | ----------------------------------- |
| AC-190 | **Income tax expense** — the period's tax charge, shown after other income and expenses, before net income. Income taxes paid are an _operating_ cash flow. | Ch. 3/5 [SOURCE-IMPLIED] | Income Statement line; Cash Flow operating section    | Amount, or computed by the tax module | Placement, cash-flow classification |
| AC-191 | **Income tax payable** — tax charged but not yet remitted; a current liability.                                                                             | Ch. 6 [SOURCE]           | Balance Sheet current liabilities; role `TAX_PAYABLE` | —                                     | Balance                             |

> The accounting core provides the accounts, the statement lines and the cash-flow classification. It never computes a tax amount. That boundary is stated in Document 2 §27 and FR-213.

---

## CM-15 — Financial Ratios

Every ratio the source discusses, with its formula, inputs, source statement, and reading. This list is complete with respect to Chapter 6; nothing has been added or omitted.

### CM-15.1 Liquidity — can the business meet its short-term obligations?

| ID     | Ratio             | Formula                                                               | Inputs from   | Reading                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------ | ----------------- | --------------------------------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-168 | **Current Ratio** | Current Assets ÷ Current Liabilities                                  | Balance Sheet | Higher is generally better. Around 1 means current assets just cover the next twelve months of obligations.                                                                                                                                                                                                                                                                                                      |
| AC-169 | **Quick Ratio**   | (Current Assets − Inventory − Prepaid Expenses) ÷ Current Liabilities | Balance Sheet | The worst-case version: can obligations be met _without_ relying on selling stock? A materially lower quick than current ratio means the business is depending on sales continuing. **Deviation from the source:** the book excludes only inventory, because its example balance sheets carry no prepaids. This product does carry them, and a prepaid rent cannot be used to pay a supplier. See conflict C-10. |

### CM-15.2 Profitability — how much profit, relative to size?

| ID     | Ratio                   | Formula                      | Inputs from                      | Reading                                                                                                                                                     |
| ------ | ----------------------- | ---------------------------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-170 | **Return on Assets**    | Net Income ÷ Total Assets    | Income Statement + Balance Sheet | How efficiently assets generate profit. Makes businesses of different sizes comparable.                                                                     |
| AC-171 | **Return on Equity**    | Net Income ÷ Owners' Equity  | Income Statement + Balance Sheet | How efficiently the owners' money generates profit.                                                                                                         |
| AC-172 | **Gross Profit Margin** | Gross Profit ÷ **Net** Sales | Income Statement                 | What share of each sale survives the cost of the goods. Comparable _within_ an industry; meaningless _across_ industries. Net sales, not gross — see §3.5a. |

### CM-15.3 Financial leverage — how much of the business is financed with debt?

| ID     | Ratio                                                                              | Formula                                                                                            | Inputs from   | Reading                                                                                  |
| ------ | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------- |
| AC-173 | **Debt Ratio**                                                                     | Total Liabilities ÷ Total Assets                                                                   | Balance Sheet | The share of assets funded by debt.                                                      |
| AC-174 | **Debt-to-Equity Ratio**                                                           | Total Liabilities ÷ Owners' Equity                                                                 | Balance Sheet | Debt financing relative to owner financing.                                              |
| AC-175 | **The leverage trade-off** (not a ratio — a relationship the product must explain) | Higher leverage raises return on equity for the same net income, and raises risk at the same time. | Derived       | Presented as a genuine trade-off with both sides stated, never as "less debt is better". |

### CM-15.4 Asset turnover — how efficiently are assets used?

| ID      | Ratio                                 | Formula                                      | Inputs from                      | Reading                                                                                                                      |
| ------- | ------------------------------------- | -------------------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| AC-176  | **Average Inventory** (input formula) | (Beginning Inventory + Ending Inventory) ÷ 2 | Balance Sheet, two dates         | Input to AC-177.                                                                                                             |
| AC-177  | **Inventory Turnover**                | COGS ÷ Average Inventory                     | Income Statement + Balance Sheet | How many times stock sells through per period. Higher suggests the business is stocking what people actually want.           |
| AC-178  | **Inventory Period**                  | 365 ÷ Inventory Turnover                     | Derived from AC-177              | Average days stock sits before selling. Lower is the flip side of higher turnover.                                           |
| AC-179  | **Receivables Turnover**              | Credit Sales ÷ Average Accounts Receivable   | Income Statement + Balance Sheet | How quickly customers pay.                                                                                                   |
| AC-180a | **Average Collection Period**         | 365 ÷ Receivables Turnover                   | Derived from AC-179              | Average days a customer invoice stays unpaid. A steady rise suggests the business needs to revisit who it extends credit to. |

**Ratio engine requirements common to all of the above:**

1. Every ratio must name its inputs and let the user click through to the underlying figures. A ratio the user cannot trace is a number they cannot trust.
2. Every ratio must state its own limitation in one plain sentence. Gross margin comparisons across industries are meaningless; a high current ratio can mean idle cash.
3. Division by zero must render as "not meaningful", never as zero, infinity, or a blank.
4. Any ratio requiring an average over a period must show both endpoints it averaged.
5. Ratios are **never** shown as a single unlabelled number with a colour. Direction, comparison basis, and limitation ship together or the ratio does not ship.

---

## CM-16 — Period Close & Equity Roll-forward

The book does not devote a chapter to closing, but it is unavoidable: Chapter 4 establishes that net income must land in retained earnings, and Chapter 8 establishes the trial balance as the pre-statement checkpoint. Everything in this module is **[SOURCE-IMPLIED]** — required by the source's own model — with the mechanism drawn from standard practice.

| ID      | Concept                                                                                                                                                                                 | Product surface                               | User input               | System computes                                              |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------ | ------------------------------------------------------------ |
| AC-180b | **Temporary accounts** — revenue, expense and distribution accounts, which measure one period only and must start each period at zero.                                                  | Account classification                        | —                        | Which accounts close                                         |
| AC-181  | **Permanent accounts** — assets, liabilities and equity, whose balances carry forward indefinitely.                                                                                     | Account classification                        | —                        | Carry-forward                                                |
| AC-182  | **Closing the books** — zeroing the temporary accounts into equity at period end.                                                                                                       | Period Close workflow                         | Confirmation             | Every closing entry                                          |
| AC-183  | **Income Summary** — the clearing account revenue and expense are closed into before the net lands in retained earnings.                                                                | System-role account                           | —                        | Two closing entries                                          |
| AC-184  | Closing sequence: revenue → Income Summary; expenses → Income Summary; Income Summary → Retained Earnings; distributions → Retained Earnings.                                           | Close engine                                  | —                        | All four steps, as reversible entries                        |
| AC-185  | **Net income flows into equity** — the arithmetic bridge of AC-164/165, made real by the close.                                                                                         | Close engine + equity statement               | —                        | —                                                            |
| AC-186  | **Adjusting entries precede closing** — accruals, prepaid releases, deferred-revenue recognition, depreciation, amortization, and inventory adjustment all land before the books close. | Period Close checklist, in order              | Review and approve each  | Proposed entries with amounts                                |
| AC-187  | **Period locking** — a closed period rejects new postings, so published statements stay reproducible.                                                                                   | `FiscalPeriod.status = LOCKED`; posting guard | Lock action (privileged) | Rejection of in-period postings                              |
| AC-188  | **Prior-period adjustment** — a correction discovered after a lock posts in the current open period, cross-referenced to the original, rather than reopening history.                   | Prior-period adjustment action                | Reason, reference        | Entry + cross-link                                           |
| AC-189  | **Opening balances** — a business migrating in starts with a balanced opening entry, not with zero.                                                                                     | Opening Balance wizard                        | Balances per account     | The balancing entry; suspense account if it does not balance |

---

## 2. Formula register

Every calculation the engine must implement, in one place, for direct traceability into Documents 3 and 4.

| #     | Formula                                                                                                                                                                                                                                                                                     | Concepts       | Engine           |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ---------------- |
| F-01  | Assets = Liabilities + Equity                                                                                                                                                                                                                                                               | AC-015         | Ledger invariant |
| F-02  | Equity = Assets − Liabilities                                                                                                                                                                                                                                                               | AC-016         | Reporting        |
| F-03  | Σ debits = Σ credits (per entry)                                                                                                                                                                                                                                                            | AC-048         | Ledger invariant |
| F-04  | Σ debits = Σ credits (system-wide)                                                                                                                                                                                                                                                          | AC-076         | Verification     |
| F-05  | Account balance = Σ debits − Σ credits, signed by normal balance                                                                                                                                                                                                                            | AC-029, AC-074 | Balance          |
| F-06  | Closing balance = Opening balance + period debits − period credits **for a debit-normal account**; Opening balance + period credits − period debits for a credit-normal account. Same normal-balance signing as F-05 — it is not optional here either.                                      | AC-070–072     | Ledger           |
| F-07  | Gross Profit = Revenue − COGS                                                                                                                                                                                                                                                               | AC-134         | Reporting        |
| F-08  | Operating Income = Gross Profit − Operating Expenses                                                                                                                                                                                                                                        | AC-160         | Reporting        |
| F-09  | Net Income = Operating Income + Other Income − Other Expenses − Income Tax Expense                                                                                                                                                                                                          | AC-162, AC-190 | Reporting        |
| F-10  | Ending RE = Beginning RE + Net Income − Distributions                                                                                                                                                                                                                                       | AC-164         | Close            |
| F-11  | Net change in cash = Operating + Investing + Financing                                                                                                                                                                                                                                      | AC-167d–g      | Reporting        |
| F-12  | Ending cash = Beginning cash + Net change in cash                                                                                                                                                                                                                                           | AC-167g        | Reporting        |
| F-13  | **Periodic COGS = Beginning Inventory + Net Purchases − Ending Inventory**, where **Net Purchases = Purchases − Purchase Returns − Purchase Discounts + Freight-In**                                                                                                                        | AC-141         | Inventory        |
| F-13a | Net Purchases = Purchases − Purchase Returns − Purchase Discounts + Freight-In                                                                                                                                                                                                              | AC-141         | Inventory        |
| F-14  | Goods Available for Sale = Beginning Inventory + Net Purchases                                                                                                                                                                                                                              | AC-142         | Inventory        |
| F-15  | FIFO COGS = Σ (units consumed from oldest layers × those layers' unit costs)                                                                                                                                                                                                                | AC-144         | Inventory        |
| F-15a | FIFO ending inventory = Σ (remaining layer quantities × their unit costs), newest layers surviving                                                                                                                                                                                          | AC-144         | Inventory        |
| F-16  | LIFO COGS = Σ (units consumed from newest layers × those layers' unit costs)                                                                                                                                                                                                                | AC-145         | Inventory        |
| F-16a | LIFO ending inventory = Σ (remaining layer quantities × their unit costs), oldest layers surviving                                                                                                                                                                                          | AC-145         | Inventory        |
| F-17a | Moving-average unit cost after a purchase = (value on hand before + purchase cost) ÷ (units on hand before + units purchased). Perpetual weighted average only.                                                                                                                             | AC-146         | Inventory        |
| F-17  | Average cost per unit = Cost of Goods Available for Sale ÷ Units Available for Sale                                                                                                                                                                                                         | AC-146         | Inventory        |
| F-18  | Average-cost COGS = Average cost per unit × Units sold                                                                                                                                                                                                                                      | AC-146         | Inventory        |
| F-19  | Average-cost ending inventory = Average cost per unit × Units on hand                                                                                                                                                                                                                       | AC-146         | Inventory        |
| F-20  | Depreciable cost = Cost − Salvage value                                                                                                                                                                                                                                                     | AC-117         | Depreciation     |
| F-21  | Straight-line periodic depreciation = Depreciable cost ÷ Periods in useful life                                                                                                                                                                                                             | AC-114         | Depreciation     |
| F-22  | DDB rate = 2 ÷ Useful life in periods                                                                                                                                                                                                                                                       | AC-125         | Depreciation     |
| F-23  | DDB periodic depreciation = Opening net book value × DDB rate, capped so book value never falls below salvage                                                                                                                                                                               | AC-125         | Depreciation     |
| F-23a | DDB final-period true-up = Opening net book value − Salvage value. Applied in the last period of the useful life so closing book value lands exactly on salvage.                                                                                                                            | AC-125         | Depreciation     |
| F-24  | Units-of-production rate = Depreciable cost ÷ Total expected units                                                                                                                                                                                                                          | AC-126         | Depreciation     |
| F-25  | Units-of-production periodic depreciation = Rate × Units this period                                                                                                                                                                                                                        | AC-126         | Depreciation     |
| F-26  | Net book value = Cost − Accumulated depreciation                                                                                                                                                                                                                                            | AC-120         | Asset register   |
| F-27  | Gain/(loss) on disposal = Proceeds − Net book value                                                                                                                                                                                                                                         | AC-122, AC-123 | Disposal         |
| F-28  | Amortization term = min(legal life, expected useful life)                                                                                                                                                                                                                                   | AC-130         | Amortization     |
| F-29  | Straight-line amortization = (Cost − Residual value) ÷ Amortization term. Residual is normally zero for an intangible, but the field exists on every asset and the formula must use it — otherwise it is inconsistent with F-20/F-21.                                                       | AC-129         | Amortization     |
| F-30  | Current Ratio = Current Assets ÷ Current Liabilities                                                                                                                                                                                                                                        | AC-168         | Ratios           |
| F-31  | Quick Ratio = (Current Assets − Inventory − Prepaid Expenses) ÷ Current Liabilities. The source excludes only inventory, because its example balance sheets carry no prepaids; this product does carry them, and a prepaid cannot be used to settle a liability. Recorded as conflict C-10. | AC-169         | Ratios           |
| F-32  | Return on Assets = Net Income ÷ Total Assets                                                                                                                                                                                                                                                | AC-170         | Ratios           |
| F-33  | Return on Equity = Net Income ÷ Owners' Equity                                                                                                                                                                                                                                              | AC-171         | Ratios           |
| F-34  | Gross Profit Margin = Gross Profit ÷ Sales                                                                                                                                                                                                                                                  | AC-172         | Ratios           |
| F-35  | Debt Ratio = Total Liabilities ÷ Total Assets                                                                                                                                                                                                                                               | AC-173         | Ratios           |
| F-36  | Debt-to-Equity = Total Liabilities ÷ Owners' Equity                                                                                                                                                                                                                                         | AC-174         | Ratios           |
| F-37  | Average Inventory = (Beginning + Ending Inventory) ÷ 2                                                                                                                                                                                                                                      | AC-176         | Ratios           |
| F-38  | Inventory Turnover = COGS ÷ Average Inventory                                                                                                                                                                                                                                               | AC-177         | Ratios           |
| F-39  | Inventory Period = 365 ÷ Inventory Turnover                                                                                                                                                                                                                                                 | AC-178         | Ratios           |
| F-39a | Average Accounts Receivable = (Beginning AR + Ending AR) ÷ 2                                                                                                                                                                                                                                | AC-179         | Ratios           |
| F-40  | Receivables Turnover = Credit Sales ÷ Average Accounts Receivable                                                                                                                                                                                                                           | AC-179         | Ratios           |
| F-41  | Average Collection Period = 365 ÷ Receivables Turnover                                                                                                                                                                                                                                      | AC-180a        | Ratios           |
| F-42  | Loan current portion = principal scheduled for repayment within 12 months of the reporting date                                                                                                                                                                                             | AC-154         | Loans            |
| F-43  | Prepaid release per period = Prepaid amount ÷ Periods covered                                                                                                                                                                                                                               | AC-090         | Adjustments      |
| F-44  | Deferred revenue recognition per period = Deferred amount ÷ Periods covered                                                                                                                                                                                                                 | AC-091         | Adjustments      |
| F-45  | Straight-line interest accrual per period = Total interest ÷ Loan term in periods                                                                                                                                                                                                           | AC-089         | Adjustments      |

---

## 3. Posting-rule catalogue — business action to journal entry

This is the operational heart of the product: the complete mapping from "what happened?" to the entry the engine produces. Accounts are named by **semantic role** (AC-039), never by number.

### 3.1 Money in

| Action (user's words)               | Condition                  | Debit                   | Credit              | Concepts       |
| ----------------------------------- | -------------------------- | ----------------------- | ------------------- | -------------- |
| I sold something and got paid now   | —                          | Money location (asset)  | Revenue category    | AC-046         |
| I sold something, they'll pay later | —                          | Accounts Receivable     | Revenue category    | AC-085, AC-104 |
| A customer paid an invoice          | —                          | Money location          | Accounts Receivable | AC-106         |
| A customer paid before I delivered  | —                          | Money location          | Unearned Revenue    | AC-091         |
| I delivered what was prepaid        | Recognition schedule fires | Unearned Revenue        | Revenue category    | AC-091         |
| I earned it but haven't billed yet  | Period end                 | Accrued Revenue (asset) | Revenue category    | AC-088         |
| I put my own money in               | —                          | Money location          | Owner Capital       | AC-100, AC-037 |
| I took out a loan                   | —                          | Money location          | Notes Payable       | AC-036, AC-050 |
| I got money that isn't sales        | —                          | Money location          | Other Income        | AC-161         |

### 3.2 Money out

| Action                               | Condition      | Debit                      | Credit            | Concepts       |
| ------------------------------------ | -------------- | -------------------------- | ----------------- | -------------- |
| I paid for something now             | —              | Expense category           | Money location    | AC-047         |
| I received something, will pay later | —              | Expense category           | Accounts Payable  | AC-086, AC-110 |
| I paid a supplier's bill             | —              | Accounts Payable           | Money location    | AC-111         |
| I paid ahead for something           | —              | Prepaid Expense (asset)    | Money location    | AC-090         |
| The prepaid period has elapsed       | Schedule fires | Expense category           | Prepaid Expense   | AC-090         |
| I owe it but haven't paid            | Period end     | Expense category           | Accrued Liability | AC-087         |
| I paid an accrued amount             | —              | Accrued Liability          | Money location    | AC-093         |
| I took money out for myself          | —              | Owner Draw / Distributions | Money location    | AC-166         |
| I repaid loan principal              | —              | Notes Payable              | Money location    | AC-036         |
| Interest accrued this period         | Period end     | Interest Expense           | Interest Payable  | AC-089         |

### 3.3 Moving money

| Action                                | Debit                      | Credit                | Concepts |
| ------------------------------------- | -------------------------- | --------------------- | -------- |
| I moved money between my own accounts | Destination money location | Source money location | AC-049   |

### 3.4 Buying goods to sell (inventory)

| Action                             | Mode      | Debit               | Credit              | Concepts       |
| ---------------------------------- | --------- | ------------------- | ------------------- | -------------- |
| I bought stock (paid now)          | Perpetual | Inventory           | Money location      | AC-132, AC-136 |
| I bought stock (on credit)         | Perpetual | Inventory           | Accounts Payable    | AC-132         |
| I bought stock                     | Periodic  | Purchases           | Money location / AP | AC-139, AC-141 |
| I returned stock to the supplier   | Perpetual | AP / Money location | Inventory           | AC-132         |
| I returned stock to the supplier   | Periodic  | AP / Money location | Purchase Returns    | AC-141         |
| I got a discount from the supplier | Periodic  | AP / Money location | Purchase Discounts  | AC-141         |
| I paid freight to receive stock    | Perpetual | Inventory           | Money location      | AC-097         |
| I paid freight to receive stock    | Periodic  | Freight-In          | Money location      | AC-141         |

### 3.5 Selling goods (the two-entry sale)

| Action                    | Mode      | Entry                | Debit                | Credit    | Concepts               |
| ------------------------- | --------- | -------------------- | -------------------- | --------- | ---------------------- |
| I sold goods              | Perpetual | 1 of 2 — the revenue | Money location or AR | Revenue   | AC-051                 |
| I sold goods              | Perpetual | 2 of 2 — the cost    | Cost of Goods Sold   | Inventory | AC-051, AC-133, AC-136 |
| I sold goods              | Periodic  | Single               | Money location or AR | Revenue   | AC-139                 |
| Stock count came up short | Perpetual | Adjustment           | Inventory Shrinkage  | Inventory | AC-143                 |

**Periodic period-end COGS — the full closing entry.** This is not a two-line entry, and getting it wrong is one of the easiest ways to misstate both profit and assets. Under the periodic system, purchases, purchase returns, purchase discounts and freight-in accumulate in their own temporary accounts all period, and **all four must be cleared** in the same entry that establishes ending inventory and derives COGS:

| Line               | Direction  | Amount                                            |
| ------------------ | ---------- | ------------------------------------------------- |
| Inventory          | **Debit**  | Ending inventory, per the physical count          |
| Purchase Returns   | **Debit**  | Its full period balance (clearing it)             |
| Purchase Discounts | **Debit**  | Its full period balance (clearing it)             |
| Cost of Goods Sold | **Debit**  | **The balancing figure** — equals F-13            |
| Inventory          | **Credit** | Beginning inventory, clearing the opening balance |
| Purchases          | **Credit** | Its full period balance (clearing it)             |
| Freight-In         | **Credit** | Its full period balance (clearing it)             |

Concepts: AC-141, AC-142. Two things follow that the shorter form obscures. First, **Inventory is debited for ending and credited for beginning** — when stock grew over the period, the net movement on Inventory is a debit, not a credit. Second, if Purchases and Freight-In are not cleared, they remain as debit balances sitting on the trial balance alongside COGS, double-counting the same cost. An earlier draft of this catalogue showed a two-line entry that did neither; it was wrong.

> The perpetual sale is where the book's point that one event can need two entries becomes concrete (AC-051). In Simple Mode the user records **one** sale and never sees that two entries were produced; both are visible in Accounting Mode.

### 3.5a Returns, discounts and credit notes on the sales side

The mirror of §3.4's purchase-side adjustments. [SOURCE-IMPLIED] — the book covers purchase-side returns and discounts through the periodic COGS equation but does not treat the sales side; these follow by symmetry and are required by any real invoicing module.

| Action                                       | Mode      | Debit                                     | Credit                                               | Concepts |
| -------------------------------------------- | --------- | ----------------------------------------- | ---------------------------------------------------- | -------- |
| A customer returned goods (credit note)      | —         | Sales Returns                             | AR or Money location                                 | AC-105   |
| …and the goods came back into stock          | Perpetual | Inventory (at the original cost consumed) | Cost of Goods Sold                                   | AC-136   |
| I gave a customer a discount after invoicing | —         | Sales Discounts                           | AR                                                   | AC-105   |
| I issued a debit note to a supplier          | —         | AP                                        | Purchase Returns (periodic) or Inventory (perpetual) | AC-110   |

**Net Sales = Sales − Sales Returns − Sales Discounts.** Gross Profit Margin (F-34) is computed on **net sales**, not gross sales; stating which one is meant is part of the ratio's definition, not a detail.

### 3.6 Fixed assets and intangibles

| Action                                  | Debit                                                                   | Credit                                   | Concepts               |
| --------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------- | ---------------------- |
| I bought equipment (paid now)           | Fixed Asset                                                             | Money location                           | AC-112                 |
| I bought equipment on a loan            | Fixed Asset                                                             | Notes Payable                            | AC-050                 |
| Depreciation for the period             | Depreciation Expense                                                    | Accumulated Depreciation                 | AC-113, AC-118, AC-119 |
| Amortization for the period             | Amortization Expense                                                    | Accumulated Amortization                 | AC-128, AC-131         |
| I sold an asset at a profit             | Money location (proceeds) + Accumulated Depreciation                    | Fixed Asset (at cost) + Gain on Disposal | AC-121, AC-122         |
| I sold an asset at a loss               | Money location (proceeds) + Accumulated Depreciation + Loss on Disposal | Fixed Asset (at cost)                    | AC-121, AC-123         |
| I scrapped a fully depreciated asset    | Accumulated Depreciation                                                | Fixed Asset (at cost)                    | AC-121                 |
| The purchase is too small to capitalize | Expense category                                                        | Money location                           | AC-014, AC-098         |

### 3.7 Corrections and period end

| Action                        | Debit                      | Credit                      | Concepts       |
| ----------------------------- | -------------------------- | --------------------------- | -------------- |
| That entry was wrong          | Every original credit      | Every original debit        | AC-064         |
| A customer will never pay     | Bad Debt Expense           | Accounts Receivable         | AC-109         |
| Close revenue                 | Each revenue account       | Income Summary              | AC-184         |
| Close expenses                | Income Summary             | Each expense account        | AC-184         |
| Close the result — profit     | Income Summary             | Retained Earnings           | AC-184, AC-185 |
| Close the result — loss       | Retained Earnings          | Income Summary              | AC-184         |
| Close distributions           | Retained Earnings          | Owner Draw / Distributions  | AC-184         |
| Opening balances at migration | Each debit-balance account | Each credit-balance account | AC-189         |

---

## 4. Accounting invariants

Conditions the system must hold true at all times. Numbered `INV-nn` and referenced by Documents 3, 4 and 6.

| ID     | Invariant                                                                                                                                                                                                                                                                                                                                                   | Source          | Enforcement                                           |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- | ----------------------------------------------------- |
| INV-01 | Within every journal entry, total debits equal total credits.                                                                                                                                                                                                                                                                                               | AC-048          | Deferred DB constraint trigger + service validation   |
| INV-02 | Across the whole ledger, Assets = Liabilities + Equity at every instant.                                                                                                                                                                                                                                                                                    | AC-015          | Continuous verification job + Balance Sheet assertion |
| INV-03 | Across the whole ledger, total debits equal total credits.                                                                                                                                                                                                                                                                                                  | AC-076          | Verification job + Trial Balance                      |
| INV-04 | Every journal line references exactly one account and carries a non-zero amount on exactly one side.                                                                                                                                                                                                                                                        | AC-060          | Service validation + DB check constraint              |
| INV-05 | Every journal entry has at least two lines.                                                                                                                                                                                                                                                                                                                 | AC-040          | Service validation + DB constraint                    |
| INV-06 | A posted entry is never updated or deleted.                                                                                                                                                                                                                                                                                                                 | AC-063          | DB triggers on UPDATE and DELETE                      |
| INV-07 | Every correction is a reversal permanently linked to its original; an entry may be reversed at most once.                                                                                                                                                                                                                                                   | AC-064          | Unique FK + service guard                             |
| INV-08 | Every reported figure is reproducible by re-deriving it from journal lines; no report reads a stored aggregate.                                                                                                                                                                                                                                             | AC-074          | Architecture rule; no balance columns exist           |
| INV-09 | For a closed period, **the change in retained earnings equals net income less distributions**. Equivalently, Net Income = ΔRetained Earnings + Distributions. Stating it the other way round — "net income equals the change in retained earnings less distributions" — is false for any period with a distribution, and an earlier draft did exactly that. | AC-164, AC-185  | Close verification                                    |
| INV-10 | The sum of all money-location balances equals the cash figure on the Balance Sheet and the ending cash on the Cash Flow Statement.                                                                                                                                                                                                                          | AC-167g         | Cross-statement tie-out                               |
| INV-11 | Ending inventory value on the Balance Sheet equals the sum of remaining inventory layers (perpetual) or the counted valuation (periodic).                                                                                                                                                                                                                   | AC-132, AC-141  | Inventory verification                                |
| INV-12 | COGS on the Income Statement equals the sum of all COGS postings for the period.                                                                                                                                                                                                                                                                            | AC-133          | Reporting derivation                                  |
| INV-13 | For every fixed asset: net book value = cost − accumulated depreciation, and accumulated depreciation never exceeds depreciable cost.                                                                                                                                                                                                                       | AC-117, AC-120  | Depreciation engine + verification                    |
| INV-14 | No posting is accepted into a locked fiscal period.                                                                                                                                                                                                                                                                                                         | AC-187          | Posting guard                                         |
| INV-15 | After closing, every temporary account has a zero balance in the closed period.                                                                                                                                                                                                                                                                             | AC-180b, AC-182 | Close verification                                    |
| INV-16 | Every ledger row belongs to exactly one business, and no query may cross that boundary.                                                                                                                                                                                                                                                                     | AC-003          | Tenant scoping + row-level security                   |
| INV-17 | Equity changes only through owner contribution, owner distribution, net income, or an explicitly classified adjustment — never as a side effect of moving money or converting assets.                                                                                                                                                                       | AC-020, AC-166  | Posting-rule constraint + trigger                     |
| INV-18 | The accounting basis of a report is always stated on the report, and a cash-basis report never presents accrual-only balances as if they were cash-basis figures.                                                                                                                                                                                           | AC-080, AC-083  | Reporting engine                                      |

---

## 5. Product feature syllabus

The concept map, reorganized as buildable modules. This is the structure Documents 2 and 6 build on.

### Module 01 — Business Setup & Foundations

Business entity and profile · business type (service / retail / mixed) · fiscal year · functional currency · accounting basis for reporting · materiality and capitalization thresholds · Chart of Accounts template selection · opening balances · users and roles.
_Concepts: AC-003, AC-004, AC-014, AC-024, AC-026, AC-098, AC-099, AC-189._

### Module 02 — Chart of Accounts

Account CRUD · five types · normal balance derivation · numbering · parent/subaccount hierarchy · archive · contra accounts · semantic system roles · liquidity classification · expense classification · cash-flow classification.
_Concepts: AC-023–AC-039, AC-150–AC-153, AC-159, AC-161, AC-167d–f._

### Module 03 — Money Locations

Bank, mobile wallet and cash instances · live balances · transfers between them · never negative without explicit overdraft permission · reconciliation to statements.
_Concepts: AC-031, AC-049._

### Module 04 — Business Actions (Simple Mode)

The "What happened?" picker · one guided form per action · plain-language confirmation showing what changed · attach proof · no debit or credit visible anywhere.
_Concepts: AC-007, AC-055, and the whole of §3._

### Module 05 — Journal (Accounting Mode)

Manual multi-line entry · balance validation as you type · reference numbering · entry detail with lines · reversal with reason · immutability · audit history · attachments.
_Concepts: AC-056–AC-066._

### Module 06 — General Ledger & T-Accounts

Per-account transaction history · opening, movements, running balance, closing · date and account filtering · T-account visualisation · drill-through from every report figure to the entries behind it.
_Concepts: AC-067–AC-074._

### Module 07 — Trial Balance

Unadjusted and adjusted · as-of date · debit/credit columns · balanced verdict · abnormal-balance flags · the honest statement of what it cannot catch · export.
_Concepts: AC-075–AC-079, AC-054._

### Module 08 — Customers, Invoicing & Receivables

Customers · quotes → invoices → receipts · payment terms and due dates · partial payment and allocation · AR aging · statements of account · bad debt write-off · receivables turnover feed.
_Concepts: AC-103–AC-109, AC-179, AC-180a._

### Module 09 — Vendors, Bills & Payables

Vendors · bills · payment terms · partial payment · AP aging · vendor statements · recurring bills.
_Concepts: AC-035, AC-110, AC-111, AC-108._

### Module 10 — Products & Inventory

Products and services · perpetual and periodic modes · cost layers · FIFO, LIFO, average cost, specific identification · purchases, returns, discounts, freight · stock counts and adjustments · shrinkage · stock valuation report · inventory turnover feed.
_Concepts: AC-132–AC-147, AC-176–AC-178._

### Module 11 — Cost of Goods Sold Engine

COGS at sale (perpetual) · COGS at period end (periodic) · the worksheet showing the equation term by term · feed into Gross Profit, Inventory, Balance Sheet.
_Concepts: AC-133, AC-134, AC-141, AC-142, AC-143._

### Module 12 — Fixed Assets & Depreciation

Asset register · capitalize-or-expense helper · categories and default useful lives · straight-line, double declining balance, units of production · salvage value · depreciation schedules and auto-posting · accumulated depreciation · net book value · disposal with gain or loss.
_Concepts: AC-112–AC-126._

### Module 13 — Intangibles & Amortization

Intangible register · legal vs. useful life with the shorter governing · straight-line amortization · accumulated amortization.
_Concepts: AC-127–AC-131._

### Module 14 — Accruals, Prepaids & Deferrals

Prepaid register with release schedules · deferred revenue register with recognition schedules · accrued expense and accrued revenue · loan interest accrual · the plain-language explanation of why each adjustment exists.
_Concepts: AC-087–AC-093, AC-090, AC-091._

### Module 15 — Period Close

Close checklist in dependency order · proposed adjusting entries for review · trial balance checkpoint · closing entries to Income Summary and Retained Earnings · period lock · reopen with approval · prior-period adjustments.
_Concepts: AC-180b–AC-189, AC-079, AC-186._

### Module 16 — Financial Statements

Income tax expense as a line before net income and income tax payable as a current liability — the core provides both; only a tax module computes an amount.
Balance Sheet with current/non-current classification and comparatives · Income Statement with gross profit, operating income and net income · Statement of Retained Earnings / Owner's Equity · Cash Flow Statement in direct and indirect presentation · every statement drillable to source entries · monthly, quarterly, annual and custom ranges · cash-basis and accrual-basis views.
_Concepts: AC-148–AC-167i._

### Module 17 — Financial Ratios & Analysis

All eleven ratios plus average inventory · inputs traceable to statement figures · plain-language interpretation with stated limitations · trend over periods · the leverage trade-off explained honestly.
_Concepts: AC-168–AC-180a._

### Module 18 — Dashboard

Money on hand · revenue, expenses, gross profit, net profit · receivables and payables with overdue amounts · inventory value · assets, liabilities, equity · selected ratios · what needs attention · recent activity.
_Concepts: AC-002, AC-009, plus figures from Modules 11, 16 and 17._

### Module 19 — Learning Layer

Contextual explanations attached to every accounting term the interface uses · a glossary · "why did this happen to my books?" on every posted action · the cash-vs-accrual demonstration · progressive disclosure into Accounting Mode.
_Concepts: AC-011, AC-012, AC-020, AC-082, AC-085, AC-093, AC-102, AC-166, and the pedagogy of the source throughout._

### Module 20 — Integrity, Audit & Verification

Immutable ledger · hash-chained audit trail · independent verification engine re-deriving every invariant · reconciliation to bank statements · backup and restore.
_Concepts: AC-066, INV-01 through INV-18._

### Module 21 — Import, Export & Accountant Handoff

Chart of accounts import · customer, vendor, product and opening-balance import · bank statement import · CSV and PDF export of every report · the accountant pack (trial balance, general ledger, all statements, supporting schedules) in one download.
_Concepts: AC-010, AC-189._

### Module 22 — Tax Boundary

Tax is a **separate engine** from accounting. The accounting core stays jurisdiction-neutral; a pluggable tax module handles rates, categories, filing periods and returns. Bangladesh VAT is one such module, not a core assumption.
_Concepts: [EXTENSION] — the source deliberately does not cover tax. See Document 2 §27._

---

## 6. Traceability summary

The **Product modules** column uses the `M01`–`M22` namespace of §5, not the `CM-nn` concept namespace of §1.

| Source chapter                                         | Concepts                                                                            | Product modules        |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------- | ---------------------- |
| Introduction                                           | AC-001, AC-002, AC-011, AC-012, AC-013                                              | M04, M18, M19          |
| Ch. 1 Accounting Equation                              | AC-015–AC-022                                                                       | M02, M16               |
| Ch. 2 Balance Sheet                                    | AC-031–AC-038, AC-148–AC-156, AC-191                                                | M02, M03, M16          |
| Ch. 3 Income Statement                                 | AC-133, AC-134, AC-135, AC-157–AC-163                                               | M11, M16               |
| Ch. 4 Statement of Retained Earnings                   | AC-038, AC-164–AC-166                                                               | M15, M16               |
| Ch. 5 Cash Flow Statement                              | AC-167a–AC-167i, AC-190                                                             | M16                    |
| Ch. 6 Financial Ratios                                 | AC-168–AC-180a, AC-191                                                              | M17                    |
| Ch. 7 What is GAAP                                     | AC-094–AC-096                                                                       | M19                    |
| Ch. 8 Debits and Credits                               | AC-030, AC-040–AC-079                                                               | M02, M04–M07, M19      |
| Ch. 9 Cash vs. Accrual                                 | AC-080–AC-093, AC-104, AC-106, AC-110, AC-111                                       | M08, M09, M14, M19     |
| Ch. 10 Other GAAP Concepts                             | AC-003, AC-008, AC-014, AC-097–AC-102                                               | M01, M12, M19          |
| Ch. 11 Depreciation                                    | AC-030, AC-062, AC-112–AC-126                                                       | M12                    |
| Ch. 12 Amortization                                    | AC-127–AC-131                                                                       | M13                    |
| Ch. 13 Inventory & CoGS                                | AC-132–AC-147                                                                       | M10, M11               |
| Conclusion                                             | AC-009, AC-010, AC-012, AC-067, AC-068                                              | M05, M06, M21          |
| Not in the source (required by the source's own model) | AC-004–AC-007, AC-023–AC-029, AC-039, AC-103, AC-105, AC-107–AC-109, AC-180b–AC-189 | M01–M03, M08, M15, M20 |

**Coverage assertion:** every heading and sub-heading in the source's table of contents maps to at least one concept above, and every concept maps to at least one product module. Document 4 carries this to the level of individual UI pages, API endpoints, database models and tests.

---

## 7. Conflicts and decisions

Where the source, the existing codebase, and standard practice disagree, the conflict is named and resolved here rather than silently.

| #    | Conflict                                                                                                                                                                                                | Resolution                                                                                                                                                                                                                       |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C-01 | The source teaches statements before mechanics; a system must build mechanics first.                                                                                                                    | Inverted in the engine, preserved in the teaching surface. §0.4.                                                                                                                                                                 |
| C-02 | The source presents LIFO as freely available; IFRS (Bangladesh) prohibits it.                                                                                                                           | Implement LIFO because the source covers it; warn at selection in IFRS jurisdictions; default to FIFO.                                                                                                                           |
| C-03 | The source's cash flow example uses direct presentation; lenders and accountants expect indirect.                                                                                                       | Generate both from the same classified data. Direct is the default beginner view.                                                                                                                                                |
| C-04 | The source is US-GAAP-framed; the likely deployment is Bangladesh (IFRS for SMEs).                                                                                                                      | The engine implements concepts common to both. Framework-specific presentation is configuration, not code. Tax is a separate module entirely.                                                                                    |
| C-05 | The existing N-FOS books strictly on a cash basis (invoices and bills never post); the source requires accrual for GAAP.                                                                                | The general ledger becomes accrual-native. Cash basis becomes a derived reporting view, not a different set of books. This is the largest single change to the existing engine.                                                  |
| C-06 | The source treats "owners' equity" as a single residual; the existing code models two named founders with hard-coded 50/50 splits.                                                                      | Generalize to an ownership model with named owners and configurable percentages, defaulting to a single owner. The 50/50 assumption is removed from the engine.                                                                  |
| C-07 | The source assumes one company; the product must serve many.                                                                                                                                            | A tenant boundary is introduced at the schema level with row-level enforcement. Non-negotiable, and the reason it must be done before any other generalization.                                                                  |
| C-08 | The source expenses immaterial purchases by judgement; software needs a number.                                                                                                                         | A configurable capitalization threshold, defaulted sensibly, presented as a suggestion the user can override — never as a hard rule.                                                                                             |
| C-09 | The source classifies interest and dividends **received** as investing cash flows. US GAAP treats them as operating; IFRS requires a stated policy election.                                            | Default to **operating**; keep the classification per-account and overridable; state the policy on the Cash Flow Statement. Recorded rather than silently following the source.                                                  |
| C-10 | The source's quick ratio excludes only inventory, because its example balance sheets carry no prepaid assets. This product creates prepaids as current assets.                                          | Exclude prepaid expenses as well. A prepaid cannot settle a liability, so including it would overstate the very thing the ratio exists to measure.                                                                               |
| C-11 | The source has no chapter on tax, but its own balance sheet and cash flow statement both carry income tax lines — one of which is load-bearing in its current-ratio example.                            | Provide the _accounts and statement lines_ for income tax expense and income tax payable in the core (AC-190, AC-191), and keep tax _computation_ entirely in the jurisdiction module. The core must never compute a tax amount. |
| C-12 | The accrual data migration would be simplest if historical entries were rewritten in place — but immutability (AC-063, INV-06) forbids editing a posted entry, and the whole trust model rests on that. | **Immutability wins.** The conversion posts new dated entries and reverses-and-reposts settlements as an explicitly flagged migration batch. No posted row is ever mutated, not even by a migration. See Document 3 §14.3.       |

---

**End of Document 1.**

---

## 8. Verification pass — what changed and why

This document was reviewed adversarially against the source text and against Documents 2–6 before release. Everything below is a correction to an earlier draft, recorded rather than quietly fixed, because a domain map that hides its own errors is not trustworthy.

**Accounting errors corrected**

| What was wrong                                                                                                                                                                                                                                                     | Correction                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| §3.5's periodic period-end COGS entry was two lines (debit COGS, credit Inventory). It never cleared Purchases, Purchase Returns, Purchase Discounts or Freight-In, and it moved Inventory in the wrong direction whenever stock grew over the period.             | Replaced with the full seven-line closing entry, with COGS as the balancing figure. §3.5. |
| F-13 computed periodic COGS on **gross** purchases, though §3.4 creates returns, discounts and freight accounts. COGS would have been overstated by returns and discounts and understated by freight.                                                              | F-13 now uses net purchases; F-13a defines them; F-14 restated.                           |
| AC-022 claimed equity moves when liabilities move "without a separate entry" — a false generalization of the book's homeowner illustration, and contradicted by §3.2 and INV-17.                                                                                   | Restated as the residual property.                                                        |
| INV-09 stated the retained-earnings identity inverted ("net income equals the change in retained earnings less distributions"), which is false for any period with a distribution — and Document 2 FR-147 made it a gate that would have rejected a correct close. | Corrected in both places.                                                                 |
| F-06 omitted the normal-balance signing that F-05 carries, so it would have returned negated balances for every liability, equity and revenue account.                                                                                                             | Signing restored.                                                                         |
| F-29 amortized on cost rather than cost less residual, inconsistent with F-20/F-21.                                                                                                                                                                                | Corrected.                                                                                |

**Deviations from the source now recorded rather than silently followed:** interest and dividends received default to _operating_ rather than the book's _investing_ (C-09); the quick ratio also excludes prepaid expenses, which the book's example balance sheets do not contain (C-10).

**Coverage gaps closed:** income tax expense and income tax payable (CM-17, AC-190/191) — the book's own Chapter 6 balance sheet carries an income tax payable that is the majority of that company's liabilities and drives its current-ratio example, and Chapter 5 shows taxes paid as an operating item; sales returns, sales discounts, credit notes and debit notes (§3.5a), with gross margin defined on net sales; four missing formulas (average receivables, moving-average unit cost, FIFO/LIFO ending inventory, the double-declining final-period true-up).

**Identifier hygiene:** concept modules renamed `CM-nn` so they no longer collide with product modules `M-nn`; Document 5's findings renamed `AUD-nn` so they no longer collide with this document's formulas `F-nn`; module ranges corrected for the lettered sub-identifiers; the concept count corrected from 163 to 200.

**One decision reversed:** the accrual data migration will **not** rewrite posted entries in place (C-12). Immutability has no exception for a migration.
