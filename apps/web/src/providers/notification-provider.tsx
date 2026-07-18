import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { toast } from '@/components/ui/use-toast.js';

export interface NotificationApi {
  notifySuccess: (title: string, description?: string) => void;
  notifyError: (title: string, description?: string) => void;
  notifyInfo: (title: string, description?: string) => void;
}

const NotificationContext = createContext<NotificationApi | null>(null);

/**
 * The semantic layer over the Toast system (toast.tsx/use-toast.ts) — a
 * page never calls `toast({variant: 'destructive', ...})` directly; it
 * calls `notifyError(...)`, keeping the variant/duration/styling decision
 * in one place instead of re-decided ad hoc per call site. This is the
 * "Notification provider" of the global infrastructure list, distinct
 * from the "Toast system" (the visual primitives it's built on).
 *
 * Deliberately NOT wired to realtime WebSocket events in this phase: the
 * Realtime integration layer's only contract (src/realtime/use-realtime.ts)
 * is cache invalidation — surfacing a toast FROM an event's payload would
 * mean trusting that payload for user-facing text, which is exactly what
 * "never trust WebSocket payloads" forbids. A future business feature that
 * wants "toast when X happens" should react to the REST data that arrives
 * after invalidation (e.g. a mutation's own `onSuccess`), not the raw
 * event.
 */
export function NotificationProvider({ children }: { children: ReactNode }) {
  const api = useMemo<NotificationApi>(
    () => ({
      notifySuccess: (title, description) => {
        toast({ title, description, variant: 'success' });
      },
      notifyError: (title, description) => {
        toast({ title, description, variant: 'destructive' });
      },
      notifyInfo: (title, description) => {
        toast({ title, description, variant: 'default' });
      },
    }),
    [],
  );

  return <NotificationContext.Provider value={api}>{children}</NotificationContext.Provider>;
}

export function useNotify(): NotificationApi {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotify() must be called within a <NotificationProvider>');
  }
  return context;
}
