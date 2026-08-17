import { Prisma } from '@prisma/client';
import type { JournalLineRepository } from '../../repositories/journal-line-repository/types.js';

/** The `sourceType` value that stamps a journal entry as belonging to one
 * asset (FR-46). Spelled once here so the depreciation engine and this
 * reader can never drift apart on the string — `depreciation.service.ts`
 * imports it rather than respelling it. */
export const ASSET_SOURCE_TYPE = 'ASSET';

/**
 * THE ONE PLACE that answers "how much depreciation has this asset
 * accumulated?" (FR-115, AUD-07).
 *
 * ── Why this module exists at all ───────────────────────────────────────
 *
 * Disposal must derive gain or loss from BOOK VALUE (cost less accumulated
 * depreciation), not from original cost. Measuring against cost was only
 * correct while accumulated depreciation was zero — which it was for the
 * whole life of the register before M12, and which is exactly what made
 * the old `proceeds.minus(asset.cost)` dangerous rather than obviously
 * broken: it produced right numbers then and would have produced silently
 * wrong ones on every disposal the moment depreciation landed, with
 * nothing failing.
 *
 * **Depreciation has now landed.** This is no longer a precaution against
 * a future module; it is the live path, and every figure it returns is a
 * real number that a real gain or loss is computed from.
 *
 * ── Why it reads the ledger and not a column ────────────────────────────
 *
 * `DepreciationSchedule` now exists, and it carries an
 * `accumulatedDepreciation` column — and this function still does not read
 * it, deliberately. The schedule is a PLAN. Its accumulated column is what
 * WILL have been depreciated by the end of a period, whether or not that
 * period has posted. Disposal must measure against what actually HAS
 * posted, and the two differ by every SCHEDULED row in between.
 *
 * The ledger is the authority (A2). Accumulated depreciation lives there
 * as the credit balance of the asset's accumulated account — a
 * contra-asset, so credit-normal, so `credit - debit` (a disposal DEBITS
 * it back out).
 *
 * ── Why the balance engine cannot answer this ───────────────────────────
 *
 * `BalanceEngine.getAccountBalance` returns the BUSINESS-WIDE balance of an
 * account. Accumulated depreciation is one shared contra-asset account
 * covering every asset the business owns, so that number is every asset's
 * depreciation added together. Removing it on a single asset's disposal
 * would be a worse error than the one this replaces — it would wipe the
 * whole company's accumulated depreciation against one laptop.
 *
 * The per-asset dimension the ledger DOES carry is the entry's own origin
 * stamp: `sourceType` / `sourceId` (FR-46, "every entry states its
 * origin"). So the attribution is done by filtering journal lines on that
 * account down to entries stamped with THIS asset — a real ledger
 * derivation, not a field.
 *
 * ── THE CONTRACT THE DEPRECIATION ENGINE HONOURS ────────────────────────
 *
 * Every depreciation entry is posted with:
 *
 *     sourceType: 'ASSET'
 *     sourceId:   <the depreciating asset's id>
 *
 * `depreciation.service.ts` does exactly that, importing
 * `ASSET_SOURCE_TYPE` from here so the two strings are one string. An
 * engine that posted without them would leave this function returning zero
 * and disposal would once again measure against cost.
 * `accumulated-depreciation.test.ts` is where that is proved.
 *
 *   TR-DEP-01 — accumulated depreciation may never exceed depreciable cost
 *     (`cost − salvageValue`), verified as invariant INV-13
 *     (`depreciation-service/inv-13.ts`). That ceiling belongs to the
 *     DEPRECIATION engine as it posts, NOT to this reader. This function
 *     reports what the ledger holds; a balance above the ceiling is a
 *     posting bug that INV-13 must surface, and silently clamping it here
 *     would hide the very defect INV-13 exists to find. So nothing here
 *     clamps.
 *
 * ── Why the ACCOUNT is passed in rather than resolved by role ───────────
 *
 * This used to resolve the `ACCUMULATED_DEPRECIATION` role itself, and
 * short-circuit to zero when no account held it. That was right when
 * depreciation did not exist and every asset was tangible. It is wrong
 * now, in a way that would have been silent: an INTANGIBLE asset's
 * depreciation is credited to ACCUMULATED_AMORTIZATION, so resolving
 * ACCUMULATED_DEPRECIATION for a patent would find an account with no
 * lines against that asset, return zero, and compute the disposal of an
 * amortized intangible against its full original cost — the exact defect
 * (AUD-07) this module was written to close, reintroduced for one class of
 * asset.
 *
 * The account is therefore taken from the ASSET ROW, where it was pinned
 * by role at acquisition. That is necessarily the same account the
 * depreciation credited, because the posting path reads the same column.
 *
 * ── The short-circuit is GONE, not merely unused ───────────────────────
 *
 * Passing the account in removes the resolver from this function's
 * dependencies entirely, and with it the `try/catch` that turned
 * `AccountRoleNotBoundError` into zero. That branch is deleted, and so is
 * the test that pinned it — this file no longer has a way to answer "zero"
 * for any reason except that the ledger genuinely holds nothing.
 *
 * Two independent facts make the deletion safe, and both are new:
 *
 *   1. `accumulatedAccountId` is a NOT NULL foreign key. An Asset row
 *      cannot exist without naming a real account, so there is no longer a
 *      state in which the account cannot be found.
 *   2. All five depreciation roles moved from `DELIBERATELY_UNBOUND_ROLES`
 *      into `REQUIRED_ACCOUNT_ROLES` in the same change. **A chart missing
 *      any one of them now fails at BOOT** (TR-COA-02), so "the role is
 *      unbound" is no longer a state a RUNNING system reaches at all — it
 *      is a startup failure with a named role, which is where it belongs.
 *      Discovering it here, on one founder's disposal, was only ever the
 *      right answer while the account was optional.
 *
 * What the reader still handles honestly is the case that remains real: an
 * account that exists and has no lines against this asset. That returns
 * zero because zero is true — a brand-new asset, one on method NONE, one
 * whose first period has not posted yet — and never because a lookup
 * failed.
 */
export async function accumulatedDepreciationFor(
  assetId: string,
  accumulatedAccountId: string,
  journalLines: JournalLineRepository,
): Promise<Prisma.Decimal> {
  const { debit, credit } = await journalLines.aggregateDebitCredit({
    accountId: accumulatedAccountId,
    journalEntry: { sourceType: ASSET_SOURCE_TYPE, sourceId: assetId },
  });

  // Contra-asset: credit-normal, so `credit - debit` — the same convention
  // BalanceEngine applies to every credit-normal account. Depreciation only
  // ever credits it, so the subtraction matters exactly when a correcting
  // or reversing entry against this asset has to net out.
  return credit.minus(debit);
}
