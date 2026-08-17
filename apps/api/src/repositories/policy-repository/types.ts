import type { Policy, Prisma } from '@prisma/client';

/**
 * Persistence for the Policy aggregate — founder-configurable key/value
 * parameters (Development Specification §7).
 *
 * ── This interface had no writer, and that was the defect ───────────────
 *
 * For its whole life this was `findAll` + `findByKey` and nothing else, so
 * FR-03 and FR-04 ("set materiality and capitalization thresholds, with
 * sensible defaults") were not merely un-surfaced — they were
 * **structurally impossible**. The rows existed, `seed.ts` filled them in,
 * and no code path in the product could change one.
 * `config/tax-policy.ts` names exactly this in its own file comment as the
 * reason it declined to store a tax rate here.
 *
 * `upsert` rather than `update`: a policy is identified by a key that means
 * something to the application, not by a row that must be created first. A
 * settings screen saving a value must not fail because a seed from three
 * releases ago never inserted that key — the value the founder typed is the
 * fact, and whether a row already existed is a detail of how the software
 * happened to be installed.
 *
 * There is deliberately no `delete`. Removing a row silently reverts the
 * system to a hard-coded default with nothing on any screen saying so,
 * which is the same class of defect as a setting nothing reads. Reverting
 * is `upsert` with the registry's default.
 */
export interface PolicyRepository {
  findAll(): Promise<Policy[]>;
  findByKey(key: string): Promise<Policy | null>;
  /**
   * Writes the value for `key`, creating the row if it is not there.
   *
   * `value` is stored exactly as given — this layer validates nothing. What
   * counts as a legal value for a key is the Policy Service's business, and
   * putting a second opinion here would let the two disagree.
   */
  upsert(key: string, value: Prisma.InputJsonValue): Promise<Policy>;
}
