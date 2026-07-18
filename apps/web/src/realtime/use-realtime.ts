import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getAuthHooks } from '@/api';
import { useAuth } from '@/auth';
import { invalidateForEvent } from '@/query/invalidation.js';

interface RealtimeMessage {
  type: string;
  payload: unknown;
}

function isRealtimeMessage(value: unknown): value is RealtimeMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    typeof (value as { type: unknown }).type === 'string'
  );
}

/**
 * WebSocket as a pure cache-invalidation signal (Phase 1E rule). Connects
 * only while an authenticated session exists; reconnects on fresh login
 * or completed session restore. A silent access-token refresh does NOT
 * require reconnecting — the backend's `/ws` route verifies the token
 * once, at handshake time, not per message (apps/api/src/routes/ws.ts),
 * so an already-open connection stays valid past the token's own expiry.
 *
 * The ENTIRE trust boundary lives in one line below: `invalidateForEvent`
 * is called with `parsed.type` only. `parsed.payload` is parsed (so a
 * malformed message can be detected) but never read into any state,
 * cache, or component prop — see src/query/invalidation.ts's own
 * documentation of why. An unrecognized `type` string is a safe no-op
 * (`invalidateForEvent` invalidates nothing for a key it doesn't know),
 * so this never needs its own event-type allowlist to stay safe.
 */
export function useRealtime(): void {
  const { status } = useAuth();
  const queryClient = useQueryClient();
  const socketRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (status !== 'authenticated') {
      socketRef.current?.close();
      socketRef.current = null;
      return;
    }

    const token = getAuthHooks()?.getAccessToken();
    if (!token) {
      return;
    }

    const wsBaseUrl = import.meta.env.VITE_WS_URL;
    const socket = new WebSocket(`${wsBaseUrl}?token=${encodeURIComponent(token)}`);
    socketRef.current = socket;

    socket.onmessage = (event) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(event.data as string);
      } catch {
        return; // Malformed message -- ignore rather than crash the session.
      }
      if (isRealtimeMessage(parsed)) {
        invalidateForEvent(queryClient, parsed.type);
      }
    };

    return () => {
      socket.close();
      socketRef.current = null;
    };
  }, [status, queryClient]);
}
