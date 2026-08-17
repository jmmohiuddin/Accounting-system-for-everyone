/**
 * Test-only. A spec-shaped in-memory `localStorage` for the mode tests.
 *
 * Node 22+ ships its own `globalThis.localStorage`, which is inert unless
 * the process was started with `--localstorage-file`. It is defined before
 * jsdom populates its globals, so jsdom's own `Storage` never lands and the
 * bare identifier `localStorage` resolves to `undefined` in this suite.
 *
 * Production code already survives that — every read and write in
 * `mode-context.tsx` is wrapped, because a real browser can refuse storage
 * too (private mode, quota, embedded webviews). But a *test* of M-06
 * persistence needs storage that actually stores, so it installs this.
 *
 * Called once from `src/test/setup.ts`, so every test file starts with a
 * working `localStorage`; call it again in a `beforeEach` to start from an
 * empty store, which is what a persistence test needs between cases.
 */
export function installLocalStorageStub(): void {
  const store = new Map<string, string>();
  const stub: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => void store.delete(key),
    setItem: (key: string, value: string) => void store.set(key, String(value)),
  };

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: stub,
  });
  if (typeof window !== 'undefined') {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      writable: true,
      value: stub,
    });
  }
}
