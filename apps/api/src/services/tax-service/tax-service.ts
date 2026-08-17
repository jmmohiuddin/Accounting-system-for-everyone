import { bangladeshVat } from './bangladesh-vat.js';
import type { TaxModule } from './types.js';

/**
 * WHICH tax module is plugged in (FR-211).
 *
 * ── Why this is a function and not an exported constant ────────────────
 *
 * The same reasoning `salesTaxRate()` used, kept for the same reason:
 * callers must not come to depend on the answer being a compile-time
 * literal. The day this resolves per business — from a `Business.jurisdiction`
 * column, once the codebase is multi-tenant — every call site here already
 * has the right shape and none of them changes.
 *
 * ── Why there is exactly one, with no registry ─────────────────────────
 *
 * A registry keyed by jurisdiction code would be the obvious generalisation
 * and is deliberately not built. There is one module; a map with one entry
 * is a lookup that cannot fail interestingly, and it would advertise
 * pluggability that nothing exercises — the same "looks configured but is
 * not" failure `config/tax-policy.ts` argued against for the `Policy`
 * table, and that `policy-registry.ts` now has a test refusing.
 *
 * What FR-211 actually requires is a defined CONTRACT, which `types.ts`
 * gives, and a core that depends only on it — which is what the single
 * function below preserves. Adding a second jurisdiction is then a map and
 * a selector, built when there is a second jurisdiction to select.
 */
export function activeTaxModule(): TaxModule {
  return bangladeshVat;
}
