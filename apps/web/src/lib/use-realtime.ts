import { useEffect, useRef, useState } from 'react';

export interface RealtimeEvent {
  type: string;
  payload: unknown;
}

/**
 * Connects to the backend's realtime WebSocket endpoint. Per Development
 * Specification §2.4: an incoming event is only ever a signal to re-fetch —
 * this hook never treats a message as authoritative data on its own. No
 * domain events exist yet (Phase 1 work); this proves the transport.
 */
export function useRealtime(token: string | null, onEvent?: (event: RealtimeEvent) => void) {
  const [connected, setConnected] = useState(false);
  const socketRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (!token) return;

    const url = `${import.meta.env.VITE_WS_URL}?token=${encodeURIComponent(token)}`;
    const socket = new WebSocket(url);
    socketRef.current = socket;

    socket.onopen = () => setConnected(true);
    socket.onclose = () => setConnected(false);
    socket.onmessage = (event) => {
      try {
        const parsed = JSON.parse(event.data) as RealtimeEvent;
        onEvent?.(parsed);
      } catch {
        // Malformed message — ignore rather than crash the session.
      }
    };

    return () => {
      socket.close();
      socketRef.current = null;
    };
  }, [token, onEvent]);

  return { connected };
}
