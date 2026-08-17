import { Prisma } from '@prisma/client';
import type { CheckResult } from '../../verification/types.js';

type QueryClient = Prisma.TransactionClient;

/**
 * ═══════════════════════════════════════════════════════════════════════
 * INV-13 — accumulated depreciation never exceeds depreciable cost
 * ═══════════════════════════════════════════════════════════════════════
 *
 * TR-DEP-01: "Accumulated depreciation may never exceed depreciable cost
 * (`cost − salvageValue`). The double-declining method's final period is
 * trued up so closing book value equals salvage exactly. Verified as
 * invariant INV-13."
 *
 * ── TO REGISTER THIS CHECK ─────────────────────────────────────────────
 *
 * `src/verification/ledger-verification.ts` belongs to another change in
 * this pass, so this function is written here rather than added there.
 * Registering it is two edits in that file:
 *
 *   1. import { checkDepreciationWithinCeiling } from
 *        '../services/depreciation-service/inv-13.js';
 *   2. add `checkDepreciationWithinCeiling(prisma)` to the array inside
 *      `runLedgerVerification`'s `await Promise.all([...])`, and add a line
 *      to that file's numbered header comment — the count there is
 *      load-bearing by its own instruction.
 *
 * The signature is `(prisma: QueryClient) => Promise<CheckResult>`, exactly
 * like the fourteen already there, and it does its own timing, so nothing
 * else in that file has to change.
 *
 * ── What it actually asserts, and why it is not a tautology ────────────
 *
 * R-09 / TR-VER-02 requires every check to be provably able to fail. This
 * one compares two GENUINELY INDEPENDENT derivations, which is the
 * distinction that sank two earlier checks in that file:
 *
 *   - The LEDGER side: the credit balance on each asset's own accumulated
 *     account, restricted to entries stamped `sourceType = 'ASSET'` and
 *     `sourceId = <this asset>`. This is what `accumulated-depreciation.ts`
 *     reads at disposal, and therefore what a gain or loss is measured
 *     against.
 *   - The REGISTER side: `cost − salvage_value` on the asset row, which is
 *     a statement of the terms the schedule was built from.
 *
 * Nothing ties the two together. The schedule generator caps every period
 * at the room remaining, so a correct engine cannot breach the ceiling —
 * but a hand-posted journal entry can, a reversal posted twice can, a
 * schedule regenerated after a term change can, and a future method added
 * without the clamp can. Each of those produces an asset whose book value
 * has gone BELOW its salvage value: the balance sheet understates fixed
 * assets, and the next disposal computes a gain that is too large by
 * exactly the breach. All four are invisible to every other check in the
 * file, because the entry itself balances perfectly.
 *
 * ── Why it reads by SOURCE STAMP and not by account balance ────────────
 *
 * `ACCUMULATED_DEPRECIATION` is one shared contra-asset account covering
 * every asset the business owns, so its balance is every asset's
 * depreciation added together and says nothing about any one of them. The
 * per-asset dimension the ledger already carries is the entry's own origin
 * stamp (FR-46), which is exactly what `accumulated-depreciation.ts`
 * filters on and exactly what the posting path stamps. Reading it any
 * other way here would verify a different number from the one disposal
 * actually uses, which is the one number that matters.
 *
 * ── Disposed assets are excluded, deliberately ─────────────────────────
 *
 * A disposal DEBITS the accumulated balance back out in full, so a disposed
 * asset's figure is zero by construction and it has no ceiling left to
 * breach. Including them would add rows that can only ever pass.
 */
export async function checkDepreciationWithinCeiling(prisma: QueryClient): Promise<CheckResult> {
  const start = performance.now();
  const id = 'depreciation-within-ceiling';
  const name =
    'Accumulated depreciation never exceeds depreciable cost, and no book value falls below salvage (INV-13, TR-DEP-01)';

  const breaches = await prisma.$queryRaw<
    {
      asset_id: string;
      asset_number: string;
      asset_name: string;
      cost: Prisma.Decimal;
      salvage_value: Prisma.Decimal;
      depreciable_cost: Prisma.Decimal;
      accumulated: Prisma.Decimal;
      excess: Prisma.Decimal;
    }[]
  >`
    WITH per_asset AS (
      SELECT a.id                                      AS asset_id,
             a.asset_number,
             a.name                                    AS asset_name,
             a.cost,
             a.salvage_value,
             (a.cost - a.salvage_value)::numeric(18,2) AS depreciable_cost,
             -- A correlated subquery rather than a LEFT JOIN with the entry
             -- filter in the ON clause: the accumulated account is SHARED
             -- across assets, so a join would pair every line on it with
             -- every asset naming it and the filter would then have to undo
             -- what the join manufactured. Contra-asset, so credit-normal,
             -- so credit minus debit: the same convention BalanceEngine
             -- applies, and the same one accumulated-depreciation.ts uses.
             COALESCE((
               SELECT SUM(jl.credit - jl.debit)
                 FROM journal_lines jl
                 JOIN journal_entries je ON je.id = jl.journal_entry_id
                WHERE jl.account_id = a.accumulated_account_id
                  AND je.source_type = 'ASSET'
                  AND je.source_id = a.id
             ), 0)::numeric(18,2)                      AS accumulated
        FROM assets a
       WHERE a.status <> 'DISPOSED'
         AND a.disposal_journal_entry_id IS NULL
    )
    SELECT asset_id,
           asset_number,
           asset_name,
           cost,
           salvage_value,
           depreciable_cost,
           accumulated,
           (accumulated - depreciable_cost)::numeric(18,2) AS excess
      FROM per_asset
     WHERE accumulated > depreciable_cost
     ORDER BY (accumulated - depreciable_cost) DESC
  `;

  const durationMs = performance.now() - start;

  if (breaches.length > 0) {
    const worst = breaches[0]!;
    return {
      id,
      name,
      status: 'FAIL',
      message:
        `${breaches.length} asset(s) have depreciated past their salvage value. ` +
        `Worst: ${worst.asset_number} "${worst.asset_name}" is ${worst.excess.toString()} ` +
        `over its depreciable cost of ${worst.depreciable_cost.toString()}. ` +
        'Fixed assets are understated on the Balance Sheet by that amount, and any disposal ' +
        'of these assets will report a gain that is too large by exactly the same figure.',
      details: breaches,
      durationMs,
    };
  }

  return {
    id,
    name,
    status: 'PASS',
    message:
      'Every asset still held has accumulated depreciation at or below its depreciable cost.',
    durationMs,
  };
}
