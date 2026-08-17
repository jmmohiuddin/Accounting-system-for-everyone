import { Prisma } from '@prisma/client';
import type { Account } from '@prisma/client';
import { AccountRoleNotBoundError } from '../account-resolver/account-resolver.service.js';
import type { AccountResolver } from '../account-resolver/types.js';
import type { JournalLineRepository } from '../../repositories/journal-line-repository/types.js';

/** The `sourceType` value that stamps a journal entry as belonging to one
 * asset (FR-46). Spelled once here so a future depreciation engine and this
 * reader can never drift apart on the string. */
export const ASSET_SOURCE_TYPE = 'ASSET';

/**
 * THE ONE PLACE that answers "how much depreciation has this asset
 * accumulated?" (FR-115, AUD-07).
 *
 * ── Why this module exists at all ───────────────────────────────────────
 *
 * Disposal must derive gain or loss from BOOK VALUE (cost less accumulated
 * depreciation), not from original cost. Measuring against cost is only
 * correct while accumulated depreciation is zero — which it is today, and
 * which is exactly what made the old `proceeds.minus(asset.cost)` dangerous
 * rather than obviously broken: it produced right numbers now and would
 * have produced silently wrong ones on every disposal the moment
 * depreciation landed, with nothing failing.
 *
 * So `disposeAsset` reads the figure from here. There is exactly one
 * source, and it is this function.
 *
 * ── Why it reads the ledger and not a column ────────────────────────────
 *
 * There is no `DepreciationSchedule` model and no `accumulatedDepreciation`
 * field, and inventing one would be a denormalised second source of truth.
 * The ledger is the authority. Accumulated depreciation lives in the ledger
 * as the credit balance of the account bound to the
 * `ACCUMULATED_DEPRECIATION` role — a contra-asset, so credit-normal, so
 * `credit - debit` (a disposal DEBITS it back out).
 *
 * Resolved BY ROLE, never by code (R-11/TR-COA-01). No account code is
 * spelled anywhere in this file.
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
 * The per-asset dimension the ledger DOES already carry is the entry's own
 * origin stamp: `sourceType` / `sourceId` (FR-46, "every entry states its
 * origin"). So the attribution is done by filtering journal lines on that
 * account down to entries stamped with THIS asset — which is a real ledger
 * derivation, not a field, and needs no schema change.
 *
 * ── THE CONTRACT A FUTURE DEPRECIATION ENGINE MUST HONOUR ───────────────
 *
 * When periodic depreciation is built (AS-03/AS-04, currently deferred),
 * every depreciation entry MUST be posted with:
 *
 *     sourceType: 'ASSET'
 *     sourceId:   <the depreciating asset's id>
 *
 * FR-46 requires an origin stamp on every entry regardless, so this asks
 * for nothing extra — it only pins WHICH values. An engine that posts
 * depreciation without them will leave this function returning zero and
 * disposal will once again measure against cost. If you are here because
 * you are building that engine: this paragraph is the thing you must not
 * skip, and `accumulated-depreciation.test.ts` is where to prove you did
 * not.
 *
 * The two spec clauses that make this concrete, so that engine's author has
 * one place to read rather than a convention to infer:
 *
 *   TR-DEP-03 — disposal computes gain or loss as `proceeds − netBookValue`
 *     and builds the entry as: debit cash for proceeds, DEBIT ACCUMULATED
 *     DEPRECIATION FOR ITS FULL BALANCE, credit the asset at full cost, and
 *     credit gain or debit loss for the balancing amount. `disposeAsset`
 *     implements exactly that shape. "Its full balance" is what this
 *     function returns, which is why the number must be per-asset and
 *     complete rather than approximate.
 *
 *   TR-DEP-01 — accumulated depreciation may never exceed depreciable cost
 *     (`cost − salvageValue`), verified as invariant INV-13. That ceiling
 *     belongs to the DEPRECIATION engine as it posts, NOT to this reader.
 *     This function reports what the ledger holds; a balance above the
 *     ceiling is a posting bug that INV-13 must catch at source, and
 *     silently clamping it here would hide the very defect INV-13 exists to
 *     surface. So nothing here clamps. (`Asset` has no `salvageValue`
 *     column today, so the ceiling is not even computable from this
 *     codebase yet — another reason it belongs to whichever change
 *     introduces that field.)
 *
 * ── Why the DISPOSAL entry is deliberately NOT stamped ──────────────────
 *
 * The disposal debits this account back out, so stamping it would look
 * symmetrical. It is not done, because `sourceType`/`sourceId` is ALSO
 * TR-TXN-04's "these entries belong to one action, reverse them together"
 * grouping key. Sharing the stamp would put an asset's twelve monthly
 * depreciation entries and its disposal into one reversal group, so
 * reversing a mistaken disposal could sweep away a year of correct
 * depreciation. Disposal happens at most once per asset (guarded in
 * `disposeAsset`) and is read from `Asset.disposalJournalEntryId`, so it
 * needs no stamp to be found.
 *
 * ── Why it is zero today ────────────────────────────────────────────────
 *
 * Two independent reasons, either one sufficient:
 *   1. Nothing in this codebase posts depreciation. No entry has ever
 *      credited the account, so its balance is zero by construction.
 *   2. `prisma/seed.ts` binds no account to `ACCUMULATED_DEPRECIATION` at
 *      all (it seeds `DEPRECIATION_EXPENSE` only), so on today's chart the
 *      role does not even resolve.
 *
 * Case 2 is handled by returning zero rather than throwing: a chart with no
 * accumulated-depreciation account cannot possibly have recorded any
 * accumulated depreciation, so zero is the correct answer, not a fallback.
 * `ACCUMULATED_DEPRECIATION` is deliberately NOT added to
 * `REQUIRED_ACCOUNT_ROLES` for the same reason — disposal must keep working
 * on a chart that has never needed the account, exactly as the GAIN/LOSS
 * roles are resolved only on the branch that actually needs them.
 */
export async function accumulatedDepreciationFor(
  assetId: string,
  resolver: AccountResolver,
  journalLines: JournalLineRepository,
): Promise<Prisma.Decimal> {
  const account = await findAccumulatedDepreciationAccount(resolver);

  // A chart with no accumulated-depreciation account cannot have recorded
  // any accumulated depreciation. Zero is therefore the correct ANSWER
  // here, not a fallback and not an error swallowed on the way past — and
  // it is written as its own branch, with its own test
  // ("is zero when no account carries the ACCUMULATED_DEPRECIATION role"),
  // precisely because a silent zero is otherwise indistinguishable from a
  // resolver bug.
  if (account === null) {
    return new Prisma.Decimal(0);
  }

  const { debit, credit } = await journalLines.aggregateDebitCredit({
    accountId: account.id,
    journalEntry: { sourceType: ASSET_SOURCE_TYPE, sourceId: assetId },
  });

  // Contra-asset: credit-normal, so `credit - debit` — the same convention
  // BalanceEngine applies to every credit-normal account. Depreciation only
  // ever credits it, so the subtraction is a no-op today; it is written the
  // correct way round rather than as a bare `credit` so that a correcting
  // or reversing entry against this asset nets out properly when one exists.
  return credit.minus(debit);
}

/**
 * `resolver.resolve` throws when a role is unbound, which is right for
 * every caller that structurally depends on its account. This one does not:
 * "unbound" is a meaningful, expected state here (today's seed binds
 * `DEPRECIATION_EXPENSE` and no accumulated-depreciation account at all),
 * so it is turned into `null` and answered by an explicit branch above.
 *
 * The narrowness matters. ONLY `AccountRoleNotBoundError` becomes `null`.
 * Anything else — a database outage, a scope mismatch — is a real failure,
 * and reading it as "therefore zero depreciation" would post a silently
 * wrong gain or loss on a real disposal: exactly the class of defect this
 * whole module exists to remove.
 */
async function findAccumulatedDepreciationAccount(
  resolver: AccountResolver,
): Promise<Account | null> {
  try {
    return await resolver.resolve('ACCUMULATED_DEPRECIATION');
  } catch (error) {
    if (error instanceof AccountRoleNotBoundError) {
      return null;
    }
    throw error;
  }
}
