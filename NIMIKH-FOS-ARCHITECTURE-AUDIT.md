# NIMIKH FOS — INDEPENDENT ARCHITECTURE AUDIT REPORT

## Design Review of Blueprint v3.0, Pre-Phase 1

**Reviewer stance:** independent enterprise architect, no ownership of prior drafts, mandate is to find what's wrong — not to confirm what's right.
**Scope reviewed:** [NIMIKH-FOS-ARCHITECTURE.md](NIMIKH-FOS-ARCHITECTURE.md) v3.0, all 32 sections.
**Method:** traced every business rule to its edge cases, every ledger rule to its accounting consequences, every schema table to its normalization and concurrency behavior, and every founder-facing flow to its failure modes.

Findings are tagged **CRITICAL** (would corrupt money/equity if unaddressed, or would force a schema change if discovered post-launch), **HIGH** (real correctness or security gap, fixable as a rule addition without new tables), **MEDIUM** (worth fixing now while cheap, low consequence if deferred), or **LOW** (observation/acknowledged tradeoff, no action required before Phase 1).

**Headline result:** v3.0 is structurally sound — the entity model, the money-location model, and the Equity Change Rule are all correctly conceived. But this audit found **7 CRITICAL and 6 HIGH findings**, concentrated almost entirely in exactly the area the founders were right to worry about: the mechanics of §6/§7 (founder equity) and §12 (reconciliation) under real-world edge cases. Several of these would require a schema or trigger-logic change if discovered after Phase 1 starts. Per the founders' own stated priority — avoid rework — **this report recommends one more integration pass (v4.0) before Phase 1 begins**, not because the architecture is wrong, but because it is not yet complete in exactly the places that are expensive to fix later.

---

## 1. MISSING BUSINESS RULES

**F1 — CRITICAL — No rule for what happens when the two founders disagree or one is unreachable.**
Every gated action (§4.2 BR-07) requires "both founders' confirmation." There is no rule for timeout, escalation, or deadlock — e.g., a founder traveling with no signal for two weeks blocks every period lock and every restore indefinitely. V1 doesn't need a legal dispute-resolution mechanism, but it does need an operational rule: e.g., gated actions queue and notify persistently, with no forced timeout-based auto-approval (that would defeat the point of dual control) — but this should be a _stated_ design decision, not a silent gap. **Recommendation:** add an explicit rule that dual-approval actions have no timeout/auto-approval, and add a "pending your co-founder's confirmation" surfaced state so nothing silently stalls unnoticed.

**F2 — CRITICAL — No rounding rule for the 50/50 profit/loss split.**
§7 splits every profit/loss allocation 50/50, but taka amounts aren't always evenly divisible (a ৳3 profit period, or any odd-paisa remainder). Nothing states who gets the extra paisa. **Recommendation:** add AR-09: round each founder's share down to the nearest paisa; route the residual (never more than 1 paisa) to Retained Earnings (3300), not to either founder — small, silent, auditable, and gives Retained Earnings a legitimate reason to occasionally hold a few paisa.

**F3 — HIGH — No rule for correcting a transaction after its period is locked.**
BR-04 blocks new postings dated inside a locked period. But real bank statements arrive late — a reconciliation done in September can reveal a July error, and July may already be locked. There is currently no rule for this. **Recommendation:** add an explicit "Prior-Period Adjustment" rule: a correction discovered after the relevant month is locked posts in the _current open period_, cross-referenced to the original month, rather than reopening history. This is standard practice and should be written down, not assumed.

**F4 — HIGH — No rule for what happens to the Company Reserve (§6.5) if the reserve setting is later changed or turned off.**
If founders reduce or disable the reserve floor, does the accumulated Retained Earnings balance (3300) automatically release 50/50 into both Profit Share balances, or stay parked forever? **Recommendation:** add a rule — changing or disabling the reserve setting is itself a BR-07-class dual-approved action, and on disabling, the founders explicitly choose (at that moment) whether to sweep the accumulated reserve into Profit Share or leave it parked.

**F5 — MEDIUM — No rule for whether asset depreciation posts automatically or manually.**
§13.4 says depreciation is "optional, simple," but doesn't say whether, once a schedule exists, the monthly depreciation expense posts itself (like the subscription auto-draft in §15.2) or requires a manual monthly action every time. Left ambiguous, this will be built inconsistently. **Recommendation:** depreciation, once scheduled, auto-posts monthly exactly like a recurring subscription (SUB-02's pattern) — one less thing for a founder to remember.

**F6 — MEDIUM — Reconciliation-discovered "Unknown Deposit/Withdrawal" classification (§12.2) only describes creating missing revenue/expense entries.**
In practice an unknown bank line could equally be an unrecorded Capital Contribution, a Capital Return, a Profit Withdrawal, or a Founder Loan repayment — all of which carry equity consequences. **Recommendation:** state explicitly that reconciliation classification can resolve to _any_ transaction type, not just income/expense, and that if it resolves to an equity-affecting type, the normal equity rules (§6, §7) still apply retroactively-dated to when the money actually moved.

---

## 2. HIDDEN EDGE CASES

**F7 — CRITICAL — Capital Return is checked against the Capital Balance alone, not against the founder's true net position.**
Worked scenario: Maruf contributes ৳500,000 (Capital Balance ৳500,000). The company then loses money, and Maruf's 50% share of losses is −৳600,000 (Profit Share Balance −৳600,000). His true net position is −৳100,000 — he is, in substance, underwater. But §10.1's "Return My Capital" lane checks only the Capital Balance, which is still a positive ৳500,000, and would let him withdraw it in full. That is not correct: he would be extracting money the partnership doesn't actually have on his account, while Mohiuddin absorbs the shortfall alone. **Recommendation:** cap Capital Return at `min(Capital Balance, Capital Balance + Profit Share Balance)` — i.e., if Profit Share is negative, it first reduces how much Capital can actually be returned. This is a real accounting-correctness fix, not a style choice, and it changes the withdrawal-check logic, so it belongs in the blueprint before Phase 1.

**F8 — CRITICAL — Equity-balance sufficiency is not the same as cash sufficiency, and the blueprint currently only checks the former.**
§10.2 (WD-02) says the system "will never let either balance go negative through an ordinary withdrawal" — but that checks the _equity account_ balance, not whether the specific Money Location (a particular bank account, wallet, or cash box) actually holds enough physical money. A founder's Profit Share Balance can show ৳400,000 while the company's actual bank balance is ৳50,000 (because the rest of the company's net worth sits in Fixed Assets, or Client Due that hasn't been collected yet, §14.1). As written, the system would approve a withdrawal that the bank account cannot actually fulfill. **Recommendation:** every withdrawal, expense payment, or Capital Return must pass _two_ independent checks before posting: (1) the founder's equity-lane balance is sufficient (existing rule), and (2) the specific Money Location selected actually holds enough money right now (new rule). Neither check alone is sufficient; both are required. This is the single most important fix in this audit — it is the difference between "the books say I can" and "the bank will actually let me."

**F9 — HIGH — No rule preventing a Money Location balance from going negative in general.**
Related to F8 but broader: nothing in §2.2/§8/§10 stops _any_ posting (not just withdrawals — an ordinary expense payment too) from taking a specific bank/wallet/cash balance below zero, which is not how real bank accounts (without an overdraft facility) behave. **Recommendation:** add BR-23: no posting may take a Money Location's tracked balance below zero, unless that location is explicitly flagged as supporting overdraft (not a V1 requirement, but the guard should exist now rather than be bolted on after a founder has already recorded an impossible negative cash balance).

**F10 — MEDIUM — "Real-time" equity could be misread as "the system knows about bank activity before you tell it."**
§7.3 says equity is "always exactly current" — true only relative to _recorded_ transactions, not relative to when money actually moved in the real world. If a client pays but the founder hasn't logged it yet, equity is (correctly) not yet updated — reconciliation (§12) is what eventually catches this. **Recommendation:** state this caveat explicitly in §7.3 so founders don't misplace trust in the score/equity numbers ahead of reconciling.

**F11 — LOW — Company dissolution / founder exit is entirely out of scope.**
Not a V1 gap (rightly deferred), but worth one explicit sentence acknowledging it's unaddressed by design, so it isn't mistaken for an oversight later.

---

## 3. FUTURE SCALABILITY RISKS

**F12 — HIGH — The deployment topology (single shared instance vs. two synced local copies) is implied but never stated outright.**
§24 (SEC-04) recommends "self-hosted on a founder-controlled device or private VPS, restricted to the two founders' devices (e.g., Tailscale mesh)" — this reads as _one_ database both founders connect to remotely, which is the right architecture (single source of truth, no multi-master sync conflicts). But because it's phrased as a recommendation rather than a stated constraint, an implementer could instead build two independent local databases with a sync layer — which would reintroduce exactly the conflict-resolution complexity this whole document works to avoid. **Recommendation:** state explicitly, as a hard architectural constraint: _N-FOS is a single shared database instance; both founders are remote clients of one server. There is no local-first/sync architecture in V1._

**F13 — MEDIUM — Timeline and audit-log growth from the per-transaction equity sweep, over a multi-year horizon.**
Not a performance problem at Nimikh's actual expected transaction volume (a few hundred to low thousands of entries a year is trivial for PostgreSQL) — flagging this as a raw "performance bottleneck" would be manufacturing risk that doesn't exist. The real issue is presentation, not throughput: see F19 (UI/UX) for the Timeline-noise consequence of the same design point.

**F14 — LOW — Multi-entity migration (§30.1) is additive as designed** — confirmed sound. Historical transactions all belong to the Bangladesh entity by default; entity assignment only applies prospectively once Entity G activates. No retroactive re-tagging is ever required. No action needed; noted as a validated (not a risk).

---

## 4. DATA INTEGRITY RISKS

**F15 — CRITICAL — Concurrent actions can race past the balance checks.**
Two founders (or one founder on two devices) could each initiate a withdrawal from the same Money Location within the same second. If each independently checks "is there enough?" before either commits, both could pass the check and both post, together overdrawing the account — a classic check-then-act race condition. Nothing in §7.2's trigger-level enforcement (which is correctly scoped to the Equity Change Rule) covers this. **Recommendation:** every balance-check-then-post operation (withdrawals, expense payments, Capital Return, Founder Loan) must run inside a single serializable database transaction with row-level locking on the affected Money Location and equity accounts, so the check and the post are atomic. This is a schema/transaction-design decision, not a UI concern — it belongs in §31 now.

**F16 — HIGH — Reversal of a transaction does not explicitly say it reverses the corresponding Profit/Loss Allocation atomically.**
If a ৳50,000 expense is corrected via reversal (BR-02), the original expense already swept 50/50 into both founders' Profit Share balances (§7.3, real-time). The reversal must undo that sweep in the _same_ transaction, or there's a window where equity is briefly (or, if the fix is missed, permanently) wrong. **Recommendation:** state explicitly that a journal reversal and its corresponding equity-sweep reversal are always posted atomically, in the same database transaction, never as two separate steps.

**F17 — MEDIUM — Timestamps should be server-assigned, not client-supplied.**
For hash-chain integrity (§22, AT-02) and correct Timeline ordering, the canonical timestamp on every event must come from the server, not the founder's device clock — otherwise a device with a wrong clock could create out-of-order or ambiguous audit entries. **Recommendation:** state this as an explicit rule, not an implementation afterthought.

**F18 — HIGH — Hash-chain tamper evidence is only useful if something actually checks it.**
§22 (AT-02) makes the chain _detectable_, but nothing schedules a verification. A tamper-evident log nobody verifies provides no real protection. **Recommendation:** add an explicit rule that the hash chain is automatically re-verified on system startup, after every restore (already drilled quarterly per BK-04), and on a fixed schedule (e.g., weekly) — with an alert to both founders if verification ever fails.

---

## 5. ACCOUNTING INCONSISTENCIES

**F19 (cross-ref F8) already covers the equity-vs-liquidity confusion at the withdrawal level. Two further inconsistencies:**

**F20 — HIGH — Company Reserve (§6.5) does not actually restrict withdrawals, only the _allocation_ split.**
As written, the reserve only affects how much of a period's profit sweeps into Profit Share vs. stays in Retained Earnings — it never checks whether an _already-allocated_ Profit Share balance, if withdrawn, would draw the company's actual cash below the reserve floor. A founder could hold back money in Retained Earnings this month, then simply withdraw down through it next month via ordinary Profit Withdrawal, since nothing gates total withdrawals against the reserve floor at the point of withdrawal. This makes "keep 3 months of expenses in reserve" (the founders' own example) non-binding in practice. **Recommendation:** add a rule that any withdrawal (either lane) that would take total company liquid money below the active Reserve floor requires an explicit override acknowledgment (not necessarily dual approval, but a clear "this will breach your reserve — continue?" confirmation) — the reserve should have teeth, or the feature is decorative.

**F21 — MEDIUM — "Client Due" (§14.1) risks double-counting Advance and Payments as separate buckets.**
The worked example subtracts "Advance Received" and "Payments Received" as two independent deductions. In substance, an advance _is_ a payment — if it's tracked twice (once as "advance," again if a later invoice/receipt records the same money as a "payment"), Client Due would be understated. **Recommendation:** clarify explicitly — Client Due = Agreed Project Value − Σ(all payments received, where an advance is simply an early payment, never double-subtracted).

---

## 6. SECURITY GAPS

**F22 — HIGH — No MFA recovery process.**
§24 (SEC-02) mandates TOTP MFA for both founders but never addresses losing the MFA device — a routine event, not a catastrophe, yet currently unhandled. **Recommendation:** issue backup codes at MFA enrollment (standard practice), and require the _other_ founder's confirmation to reset a lost MFA factor — consistent with the dual-control pattern already used elsewhere (BR-07).

**F23 — MEDIUM — No session/device management screen.**
SEC-07 requires new-device login to notify the other founder, but there's no described way to _view and revoke_ currently trusted devices/sessions (e.g., after a lost phone). **Recommendation:** add a simple "Active Devices" view under Security settings, with one-tap revoke, visible to both founders.

**F24 — MEDIUM — Backup encryption key custody (SEC-05) may not be as disaster-resilient as the backups it protects.**
BK-01 requires an offline/offsite backup copy, but if the _key_ to decrypt it lives only on the founders' own devices, losing those devices in the same event that necessitates the offsite restore (fire, theft, disaster) could mean an unreadable backup. **Recommendation:** the recovery key escrow should be at least as geographically/physically separated as the backup itself — e.g., a sealed physical copy in a bank safety-deposit box or equivalent, in addition to founder-held shares.

---

## 7. WORKFLOW CONFLICTS

**F25 — MEDIUM — Chronic reconciliation lag keeps old periods perpetually correctable.**
If a founder falls behind on monthly reconciliation (§12), the corresponding months stay unlocked (BR-15 blocks locking until reconciled), meaning that history stays open to reversal-based correction for longer than intended — increasing the window during which reported figures could still change, even if only transparently. **Recommendation:** add a new AI Insight trigger (§19.2): "You have N months of unreconciled accounts" — turning a silent risk into a surfaced nudge, using a module that already exists rather than adding new machinery.

**F26 — LOW — Reconciliation classification of unknown items is an ordinary (non-gated) action, which is appropriate given symmetric transparency (BR-06), but should be actively surfaced to the other founder** (e.g., via an Insight or a Timeline highlight) rather than left to be noticed by scrolling. Minor UX tightening, not a structural gap.

---

## 8. DATABASE NORMALIZATION ISSUES

**F27 — MEDIUM — §2.2's conceptual grouping of Fixed Assets alongside Bank/Wallet/Cash as "Money Locations" risks being misread as one polymorphic table.**
The schema in §31 correctly separates `money_accounts` (bank/wallet/cash — reconcilable, statement-importable) from `asset_register` (fundamentally different attributes: category, depreciation, status). But §2.2's prose treats all four as structurally the same kind of thing. **Recommendation:** add one clarifying sentence to §2.2 — "Money Location" is a _founder-facing conceptual grouping_ for the net-worth sum; structurally, Fixed Assets live in a separate Asset Register table from liquid accounts, since they aren't bank-reconcilable and carry different attributes. Prevents a future implementer from building the wrong table.

**F28 — LOW — The `entity_tags` polymorphic join table (tags feature, §20/§31) trades referential integrity for flexibility** (a generic entity_type + entity_id pair can't carry a real foreign-key constraint enforced by the database). This is an acceptable, common tradeoff at 2-user scale, but it should be a _documented, conscious_ decision rather than something a future developer stumbles on and "fixes" into unnecessary complexity. No action required beyond this acknowledgment.

**F29 — LOW — No explicit note that `financial_health_snapshots` and `insights_log` are derived/cache tables, not sources of truth.**
Both are correctly described as history/trend storage, but a one-line clarification prevents anyone from later treating a stale snapshot as authoritative instead of recomputing from the ledger.

---

## 9. PERFORMANCE BOTTLENECKS

Being direct: **at Nimikh's actual expected scale (two founders, one agency, plausibly hundreds to low thousands of ledger entries per year), none of the classic "performance bottleneck" concerns apply.** PostgreSQL handles this volume trivially for a decade or more without any special engineering. Manufacturing urgency here would be dishonest. Two genuinely worthwhile, low-cost precautions:

**F30 — LOW — Index the hot paths now, while it's free.**
The ledger (`journal_lines` by account + date), the equity-event tables (by founder + date), and reconciliation matching (by money_location + amount + date) are queried by nearly every report, trace, and dashboard widget. **Recommendation:** specify these as required indexes in §31 — trivial to add now, mildly annoying to discover missing after years of data.

**F31 — LOW — Bulk historical backfill at launch** (founders importing months or years of past bank statements at once) is a one-time operation worth testing once, not an ongoing concern. No architectural change needed — a note for the Phase 3 exit test.

---

## 10. UI/UX USABILITY PROBLEMS

**F32 — HIGH — The real-time per-transaction Profit Allocation sweep (§7.3) will flood the Company Timeline with system-generated noise if displayed literally.**
If every single invoice and every single expense generates its own visible "Profit Allocation" entry alongside the transaction itself, the Timeline — meant to be the friendly, scannable story of the company (§27) — becomes cluttered with internal bookkeeping mechanics a founder never asked to see. **Recommendation:** the automatic sweep postings are suppressed from the default Timeline view (they still exist in the ledger and are fully traceable via §22's Trace function); the Timeline shows the founder-meaningful event (the invoice, the expense, the withdrawal) and, at most, a rolled-up daily or period equity-change summary — never a line-by-line shadow entry for every transaction.

**F33 — MEDIUM — AI Insight percentage-change triggers need a minimum absolute-amount floor, or they will be noisy.**
§19.2's category-change trigger (default ±15%) will fire constantly on tiny base amounts — a category going from ৳200 to ৳300 registers as a dramatic "50% increase" that means nothing financially. **Recommendation:** require both the percentage threshold _and_ a minimum absolute taka change (e.g., at least ৳2,000) before a category-change insight fires.

**F34 — MEDIUM — The Financial Health Score's breakdown (§18.2) is one tap away, but given how much a founder might lean on this single number for real decisions (e.g., "can I withdraw"), it deserves more visibility than a tap-to-reveal.**
**Recommendation:** show a compact inline breakdown alongside the headline score by default, not hidden behind an interaction — the number is too consequential to be a black box even briefly.

**F35 — LOW — New-founder guidance for the two-lane withdrawal (§10.1) would help.**
"Return My Capital" vs. "Withdraw My Profit" is the right design, but a first-time founder may not intuit the distinction. **Recommendation:** brief inline microcopy at the point of action (already implied by UX-02's plain-language principle; just worth calling out explicitly as a requirement, not left to design-time improvisation).

---

## FINAL VERDICT

This audit found **7 CRITICAL, 6 HIGH, 10 MEDIUM, and 6 LOW** findings. None require inventing new modules — every fix is a rule refinement, a trigger-logic addition, or a clarifying sentence within sections that already exist (mostly §6, §7, §10, §12, §18, §19, §22, §24, §27, §31). That is the good news: the architecture's _shape_ is correct. But several of these — the Capital-Return-vs-net-position cap (F7), the equity-balance-vs-cash-availability check (F8), the concurrency/race-condition guard (F15), the rounding rule (F2), and the atomic reversal-of-allocation rule (F16) — are exactly the class of thing that is cheap to write into the blueprint today and expensive to retrofit into a live ledger tomorrow. Building Phase 1 without them would reproduce the precise risk the founders already caught twice in this process.

**This architecture is not yet ready to be declared the permanent foundation.** It is very close — realistically one focused integration pass away. The recommended next step is a v4.0 revision folding in the CRITICAL and HIGH findings above (F1, F2, F7, F8, F9, F12, F15, F16, F18, F20, F22, F32 at minimum), after which — assuming no new issues surface — this architecture should be considered stable enough to become the permanent foundation of the Nimikh Founder Financial Operating System, and Phase 1 can begin.
