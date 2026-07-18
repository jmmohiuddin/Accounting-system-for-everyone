import type { ReactNode } from 'react';
import { useRealtime } from './use-realtime.js';

/**
 * Thin wiring component — must sit inside both `<AuthProvider>` and
 * `<QueryClientProvider>` in the app tree (it calls `useAuth()` and
 * `useQueryClient()`). Renders nothing itself; the WebSocket connection
 * and cache invalidation are entirely a side effect of `useRealtime()`.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  useRealtime();
  return <>{children}</>;
}
