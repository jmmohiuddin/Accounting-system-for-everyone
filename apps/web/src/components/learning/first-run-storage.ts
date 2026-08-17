/**
 * "Has this reader met this concept before?" — the one piece of state the
 * learning layer keeps.
 *
 * It lives in `localStorage`, keyed per reader *and* per business, because
 * two founders sharing a laptop have not both learned the same thing, and a
 * founder opening a second set of books meets its first sale for the first
 * time again. The scope id arrives on the learning context (see
 * `learning-context.tsx`); with nothing wired it falls back to one shared
 * scope, which is correct for a single-founder install.
 *
 * Deliberately not on the server: it carries no financial meaning, it must
 * never make a posting wait for a round trip, and its worst possible failure
 * — one panel shown a second time on a new device — costs four seconds. So
 * every access is wrapped and every failure means "show it", never "hide it
 * forever". Storage genuinely is absent sometimes: Safari private mode
 * throws, embedded webviews refuse, and Node 22 defines an inert global that
 * shadows jsdom's in this test suite.
 */

const PREFIX = 'nfos.learning.seen.v1';

export function firstRunStorageKey(scopeId: string, noteKey: string): string {
  return `${PREFIX}.${scopeId}.${noteKey}`;
}

/** Resolved per call rather than cached: a test may install storage after
 * this module has been imported, and a browser may revoke it mid-session. */
function storage(): Storage | null {
  try {
    const candidate = (globalThis as { localStorage?: Storage }).localStorage;
    return candidate ?? null;
  } catch {
    return null;
  }
}

export function hasSeenFirstRun(scopeId: string, noteKey: string): boolean {
  try {
    return storage()?.getItem(firstRunStorageKey(scopeId, noteKey)) != null;
  } catch {
    // No storage. Showing the explanation again is the safe failure;
    // suppressing it forever is not.
    return false;
  }
}

export function markFirstRunSeen(scopeId: string, noteKey: string): void {
  try {
    storage()?.setItem(firstRunStorageKey(scopeId, noteKey), new Date().toISOString());
  } catch {
    // Nothing to do — see above.
  }
}

/** Support and test hook: forget one note, so it is explained again. */
export function forgetFirstRun(scopeId: string, noteKey: string): void {
  try {
    storage()?.removeItem(firstRunStorageKey(scopeId, noteKey));
  } catch {
    // Nothing to do — see above.
  }
}
