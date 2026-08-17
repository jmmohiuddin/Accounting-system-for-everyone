import { describe, expect, it } from 'vitest';
import { AccountRole } from '@prisma/client';
import {
  DELIBERATELY_UNBOUND_ROLES,
  REQUIRED_ACCOUNT_ROLES,
} from '../../../src/services/account-resolver/account-resolver.service.js';

/**
 * Every `AccountRole` is either REQUIRED at startup or deliberately
 * unbound with a stated reason — and nothing is allowed to be neither.
 *
 * ── The defect this exists to prevent ───────────────────────────────────
 *
 * `resolve()` THROWS for a role with no account behind it. So a role that
 * is in the enum, absent from `REQUIRED_ACCOUNT_ROLES` and unbound in the
 * chart is a latent throw: TR-COA-02's startup check only verifies the
 * roles it is handed, so an unlisted one is never checked, and CI never
 * exercises it because nothing calls it. It fires on the day something
 * first does — in front of whoever performed the action.
 *
 * `PURCHASE_RETURNS` and `PURCHASE_DISCOUNTS` did exactly that. Both sat
 * in this enum from the semantic-roles migration with no account bound to
 * either. Nothing noticed for weeks. The vendor credit note (FR-87) was
 * the first caller and discovered them by throwing.
 *
 * ── Why it enumerates from Prisma ───────────────────────────────────────
 *
 * A hand-maintained list that mirrors a generated one goes stale silently
 * by default — that is the whole failure mode. `Object.values(AccountRole)`
 * comes from the schema, so a role added there and forgotten here fails on
 * the next run rather than whenever someone happens to look.
 *
 * This is the same guard shape that has already caught three real gaps in
 * this codebase: an unclassified journal entry type, an `ASSET_DISPOSAL`
 * case that predated the change exposing it, and thirty-nine unlabelled
 * audit event types.
 */
describe('AccountRole coverage', () => {
  it('classifies every role as required or deliberately unbound, leaving none unconsidered', () => {
    const required = new Set<string>(REQUIRED_ACCOUNT_ROLES);
    const unbound = new Set(Object.keys(DELIBERATELY_UNBOUND_ROLES));

    const unconsidered = Object.values(AccountRole).filter(
      (role) => !required.has(role) && !unbound.has(role),
    );

    expect(
      unconsidered,
      'These roles are in the AccountRole enum but neither required at startup nor ' +
        'recorded as deliberately unbound. Each is a latent throw: resolve() fails for ' +
        'an unbound role, and nothing will discover it until something calls it. Add ' +
        'each to REQUIRED_ACCOUNT_ROLES, or to DELIBERATELY_UNBOUND_ROLES with the ' +
        'reason it has no account.',
    ).toEqual([]);
  });

  it('never lists a role as both required and deliberately unbound', () => {
    // The two lists mean opposite things, so an overlap is not a harmless
    // duplicate — it is a role the startup check demands and the code says
    // nothing needs. One of the two statements is wrong.
    const unbound = new Set(Object.keys(DELIBERATELY_UNBOUND_ROLES));
    expect(REQUIRED_ACCOUNT_ROLES.filter((role) => unbound.has(role))).toEqual([]);
  });

  it('gives every deliberately-unbound role a non-trivial reason', () => {
    // A reason is the point of the list. Without one, "deliberately
    // unbound" is indistinguishable from "nobody got round to it", and the
    // next reader cannot tell whether binding it is a bug fix or a
    // Phase 2 feature.
    for (const [role, reason] of Object.entries(DELIBERATELY_UNBOUND_ROLES)) {
      expect(reason?.trim().length ?? 0, `${role} has no stated reason`).toBeGreaterThan(20);
    }
  });

  it('proves the coverage check can fail (R-09)', () => {
    // Without this, a check that silently classified everything would look
    // identical to one doing its job.
    //
    // ── Why the role this drops is DERIVED and not named ────────────────
    //
    // It used to drop 'INVENTORY', a literal, chosen because that role was
    // then unbound. M10/M11 gave the inventory engine a caller, INVENTORY
    // moved into REQUIRED_ACCOUNT_ROLES, and this guard started asserting
    // against a role that was no longer in the set it was removing from —
    // so it failed while the check it guards was working perfectly.
    //
    // Naming a different unbound role would only move the same trap one
    // module along: every role on that list is there because its engine has
    // not shipped YET, so every one of them is a future failure of exactly
    // this kind. Taking whichever role happens to be first instead tests
    // the property — "remove a role from the classification and the check
    // notices" — rather than a fact about this week's roadmap.
    const required = new Set<string>(REQUIRED_ACCOUNT_ROLES);
    const unbound = new Set(Object.keys(DELIBERATELY_UNBOUND_ROLES));

    const dropped = [...unbound][0];
    // If the unbound list is ever empty, this guard proves nothing and must
    // say so out loud rather than passing vacuously — the exact failure mode
    // it exists to prevent in the check itself.
    expect(
      dropped,
      'no deliberately-unbound role to drop; this guard proves nothing',
    ).toBeDefined();
    unbound.delete(dropped as string);

    const unconsidered = Object.values(AccountRole).filter(
      (role) => !required.has(role) && !unbound.has(role),
    );
    expect(unconsidered).toContain(dropped);
  });
});
