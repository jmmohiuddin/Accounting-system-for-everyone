import type { Account } from '@prisma/client';
import { addFigures } from './statement-support.js';
import type { StatementFigure } from './types.js';

/**
 * ══════════════════════════════════════════════════════════════════════
 *  FR-11 — parent/subaccount rollup on a statement section
 * ══════════════════════════════════════════════════════════════════════
 *
 * `Account.parentAccountId` has been stored, validated, same-type-checked
 * and cycle-checked since the semantic-roles migration. It reached the DTO,
 * the Chart of Accounts form set it, and the form's own hint told the
 * founder that "a subaccount rolls up into its parent on every report".
 * Nothing rolled up. Grepping `report-service/` for `parentAccount`
 * returned nothing at all — a chart with subaccounts reported as if it were
 * flat, and the only user-facing statement about the feature was false.
 *
 * ══════════════════════════════════════════════════════════════════════
 *  Why this is ADDITIVE, and why that was the important decision
 * ══════════════════════════════════════════════════════════════════════
 *
 * A section's total is `sumFigures(lines.map((line) => line.figure))`. The
 * obvious implementation — fold a child's figure into its parent's `figure`
 * and leave both lines in the array — **double-counts every child in the
 * section total**, and the Balance Sheet would still balance if the same
 * mistake were made symmetrically on both sides. That is the worst class of
 * bug available here: wrong, and self-consistently wrong.
 *
 * So `figure` is left strictly alone. It stays the account's OWN balance,
 * every account still contributes exactly once to its section, and the
 * section total is arithmetically untouched by this feature. The rollup is
 * carried in two new fields beside it:
 *
 *   `depth`            — 0 for a top-level line, 1 for its child, and so on.
 *   `rolledUpFigure`   — own balance plus every descendant's.
 *
 * A renderer that ignores both gets exactly the statement it got before
 * this file existed. One that reads them indents by `depth` and shows
 * `rolledUpFigure` on any line that has children. Neither can produce a
 * total that disagrees with the other.
 *
 * This mirrors what `BalanceSheetLine.grossFigure` / `contraLines` already
 * do for accumulated depreciation: the structural relationship travels
 * beside the figure rather than being baked into it.
 *
 * ══════════════════════════════════════════════════════════════════════
 *  Nesting is per SECTION, never across sections
 * ══════════════════════════════════════════════════════════════════════
 *
 * `ChartOfAccountsService` enforces that a subaccount shares its parent's
 * TYPE. It does not enforce that they share a `liquidityClass`, so a
 * CURRENT-classified child under a non-current parent is legal today and
 * the two land in different Balance Sheet sections. Nesting across that
 * boundary would move a figure out of the section it belongs in, so a line
 * whose parent is not in the same section is treated as a root here — it
 * keeps its own place and its own total, and nothing is lost from the
 * section it was classified into.
 *
 * A derived line — a loan split portion, unclosed earnings — has no
 * `accountId` at all. Those are roots by construction.
 */

/** The minimum a line must expose to take part in a rollup. */
export interface RollupCandidate {
  /** Null on a line that is not a single account. */
  accountId: string | null;
  figure: StatementFigure;
}

/** What a rollup adds to a line. Both fields are safe to ignore. */
export interface RollupFields {
  /** 0 at the top. A renderer indents by this; nothing else depends on it. */
  depth: number;
  /**
   * Own balance plus every descendant's, in this section.
   *
   * Equal to `figure` for a line with no children, which is most of them —
   * a chart with no hierarchy gets `rolledUpFigure === figure` everywhere
   * and the field costs a reader nothing.
   */
  rolledUpFigure: StatementFigure;
}

/**
 * Re-orders one section's lines so each parent is followed by its
 * descendants, and stamps `depth` and `rolledUpFigure` on every line.
 *
 * ── Ordering ───────────────────────────────────────────────────────────
 *
 * Roots keep the order they arrived in — which is account code order, the
 * order every other statement uses — and a parent's children follow it in
 * that same order. Sorting the whole list would change the order of a
 * statement for every business, including the overwhelming majority whose
 * chart is flat, in exchange for nothing.
 *
 * ── Termination ────────────────────────────────────────────────────────
 *
 * `ChartOfAccountsService.assertHierarchyValid` refuses to create a cycle,
 * so the graph is a forest. This walk does not rely on that: it visits each
 * line at most once through a `placed` set, so a cycle that reached the
 * database by some other route produces a flat section rather than a hung
 * request. A report that renders is worth more than a report that is
 * theoretically better shaped.
 */
export function applyRollup<T extends RollupCandidate>(
  lines: T[],
  accountsById: Map<string, Account>,
): (T & RollupFields)[] {
  if (lines.length === 0) return [];

  const lineByAccountId = new Map<string, T>();
  for (const line of lines) {
    if (line.accountId !== null) lineByAccountId.set(line.accountId, line);
  }

  // A parent only counts when it is in THIS section — see the header.
  const parentOf = (line: T): string | null => {
    if (line.accountId === null) return null;
    const parentId = accountsById.get(line.accountId)?.parentAccountId ?? null;
    if (parentId === null) return null;
    return lineByAccountId.has(parentId) ? parentId : null;
  };

  const childrenOf = new Map<string, T[]>();
  const roots: T[] = [];
  for (const line of lines) {
    const parentId = parentOf(line);
    if (parentId === null) {
      roots.push(line);
      continue;
    }
    const siblings = childrenOf.get(parentId) ?? [];
    siblings.push(line);
    childrenOf.set(parentId, siblings);
  }

  // Nothing nests. Return the input untouched apart from the two fields,
  // which is the path almost every business takes.
  if (childrenOf.size === 0) {
    return lines.map((line) => ({ ...line, depth: 0, rolledUpFigure: line.figure }));
  }

  const placed = new Set<T>();
  const result: (T & RollupFields)[] = [];

  const walk = (line: T, depth: number): StatementFigure => {
    // Visited already: a cycle, or a line reachable two ways. Either is a
    // data fault rather than a shape this function should try to render.
    if (placed.has(line)) return line.figure;
    placed.add(line);

    const slot = result.length;
    // Reserve the parent's place before descending, so the parent is
    // emitted above its children even though its total is only known after
    // them.
    result.push({ ...line, depth, rolledUpFigure: line.figure });

    let total = line.figure;
    const children = line.accountId === null ? [] : (childrenOf.get(line.accountId) ?? []);
    for (const child of children) {
      total = addFigures(total, walk(child, depth + 1));
    }

    result[slot] = { ...line, depth, rolledUpFigure: total };
    return total;
  };

  for (const root of roots) walk(root, 0);

  // Anything a cycle stranded still has to appear. A statement that
  // silently omits a balance is worse than one that renders it flat.
  for (const line of lines) {
    if (!placed.has(line)) {
      result.push({ ...line, depth: 0, rolledUpFigure: line.figure });
    }
  }

  return result;
}
