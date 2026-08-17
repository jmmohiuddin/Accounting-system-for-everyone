import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

/**
 * Document 8 §2 — the mode system.
 *
 * Two states, never a third (§6.3 "Mode Switch: two states, no third").
 * `SIMPLE` is the default: §2.3 is explicit that many owners will stay in
 * Simple mode permanently and that this is a success, not an incomplete
 * adoption, so the default is not an onboarding stage anybody graduates out
 * of.
 */
export type Mode = 'SIMPLE' | 'ACCOUNTING';

export const MODES = ['SIMPLE', 'ACCOUNTING'] as const;

/** §2.3 / §2.4 — Simple is the default and staying there is a valid outcome. */
export const DEFAULT_MODE: Mode = 'SIMPLE';

/**
 * N-FOS is single-business today, so there is no business id to read from
 * the session yet. M-06 ("persists per device and per business") still has
 * to be honoured by the storage shape rather than retrofitted later, so the
 * business is a named constant that `ModeProvider` takes as a prop — when a
 * real business id exists, it is passed in and every existing key keeps
 * working because the key already has a slot for it.
 */
export const DEFAULT_BUSINESS_ID = 'nimikh';

/** The user slot when nobody is signed in (the pre-auth shell). */
const ANONYMOUS_USER_ID = 'anonymous';

/**
 * M-01 + M-06 together decide this key. M-01: mode is a **per-user**
 * preference *within a business*, not a per-business setting — a bookkeeper
 * and an owner can be in the same books, in different modes, at the same
 * time, so the user id must be in the key. M-06: it persists per device and
 * per business — `localStorage` is per-device by construction, and the
 * business id is the other half of the key.
 *
 * Keying on only one of the two is the bug this function exists to prevent:
 * key on the business alone and one user's switch changes the other's view;
 * key on the user alone and switching business silently carries a mode
 * across books it was never chosen for.
 */
export function modeStorageKey(businessId: string, userId: string | null | undefined): string {
  return `nfos.mode:${businessId}:${userId || ANONYMOUS_USER_ID}`;
}

function isMode(value: unknown): value is Mode {
  return value === 'SIMPLE' || value === 'ACCOUNTING';
}

export function loadStoredMode(storageKey: string): Mode {
  try {
    const stored = localStorage.getItem(storageKey);
    if (isMode(stored)) return stored;
  } catch {
    // Storage unavailable (private mode, quota, SSR) — the default applies.
  }
  return DEFAULT_MODE;
}

function storeMode(storageKey: string, mode: Mode): void {
  try {
    localStorage.setItem(storageKey, mode);
  } catch {
    // Best effort. A mode that does not survive a reload is a small loss;
    // a crash on a storage-disabled browser is not acceptable.
  }
}

export interface ModeContextValue {
  /** The current presentation mode. **Presentation only** (M-02). */
  mode: Mode;
  /** Switches mode and persists the choice for this user + business. */
  setMode: (mode: Mode) => void;
  /** Convenience readers, so screens stop writing `mode === 'SIMPLE'`. */
  isSimple: boolean;
  isAccounting: boolean;
}

/**
 * Deliberately narrow. There is no `canPost`, no `role`, no `permissions`
 * and no data on this context, and there never may be — M-07: permissions
 * are independent of mode. A Viewer in Accounting mode still cannot post; a
 * bookkeeper in Simple mode still can. The moment an authorization answer is
 * reachable from this context, the mode switch becomes a security surface,
 * which §2.2 says it must never be. `mode-context.test.tsx` asserts the
 * shape.
 */
const ModeContext = createContext<ModeContextValue | null>(null);

export interface ModeProviderProps {
  children: ReactNode;
  /** The signed-in user (M-01). `null` before a session exists. */
  userId?: string | null;
  /** The business whose books are open (M-06). */
  businessId?: string;
  /** Test/story seam: force an initial mode instead of reading storage. */
  initialMode?: Mode;
}

/**
 * Owns nothing but a presentation preference (M-02). It performs no network
 * call, touches no query cache, and cannot change which records exist — the
 * only side effect it has is one `localStorage.setItem`.
 */
export function ModeProvider({
  children,
  userId = null,
  businessId = DEFAULT_BUSINESS_ID,
  initialMode,
}: ModeProviderProps) {
  const storageKey = modeStorageKey(businessId, userId);
  const [mode, setModeState] = useState<Mode>(() => initialMode ?? loadStoredMode(storageKey));

  // The user and business are not known on the very first render (session
  // restore is still in flight), so the key changes underneath us exactly
  // once per sign-in. Re-read on that *change* rather than stranding the user
  // on the anonymous default — this is what makes M-01 observable: two users
  // on the same device, in the same books, each land on their own stored
  // mode. Guarded by a ref so the first run is a no-op: re-reading storage on
  // mount would silently discard an explicit `initialMode`, and would fight
  // StrictMode's double-invoked effects.
  const appliedKeyRef = useRef(storageKey);
  useEffect(() => {
    if (appliedKeyRef.current === storageKey) return;
    appliedKeyRef.current = storageKey;
    setModeState(loadStoredMode(storageKey));
  }, [storageKey]);

  const setMode = useCallback(
    (next: Mode) => {
      setModeState(next);
      storeMode(storageKey, next);
    },
    [storageKey],
  );

  const value = useMemo<ModeContextValue>(
    () => ({ mode, setMode, isSimple: mode === 'SIMPLE', isAccounting: mode === 'ACCOUNTING' }),
    [mode, setMode],
  );

  return <ModeContext.Provider value={value}>{children}</ModeContext.Provider>;
}

export function useMode(): ModeContextValue {
  const context = useContext(ModeContext);
  if (!context) {
    throw new Error('useMode() must be called within a <ModeProvider>');
  }
  return context;
}
