import { type ReactNode } from 'react';
import { useAuth } from '@/auth';
import { AppPeriodProvider } from './app-period.js';
import { ModeProvider } from './mode-context.js';

/**
 * The app's wiring of `ModeProvider` — the only place mode meets the session.
 *
 * `ModeProvider` itself takes the user and business as plain props so that it
 * has no dependency on auth and can be rendered in a test with two lines.
 * This wrapper is the one component that reads `useAuth()` to supply them,
 * which keeps M-01 ("per-user preference within a business") wired without
 * making every test that renders a mode-aware screen also stand up a session.
 *
 * It reads the founder's **id only**. Nothing about the session's rights
 * crosses into the mode context — M-07.
 *
 * It also wires `AppPeriodProvider`, the header's other per-user
 * presentation preference (§6.3's period selector), for exactly the same
 * reason and from exactly the same id — one component reading the session
 * instead of two.
 */
export function AppModeProvider({ children }: { children: ReactNode }) {
  const { founder } = useAuth();
  const userId = founder?.id ?? null;
  return (
    <ModeProvider userId={userId}>
      <AppPeriodProvider userId={userId}>{children}</AppPeriodProvider>
    </ModeProvider>
  );
}
