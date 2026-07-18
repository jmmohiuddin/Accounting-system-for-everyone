import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthStatus } from '@/auth/auth-context.js';
import { useRealtime } from './use-realtime.js';

const { useAuthMock, getAuthHooksMock, invalidateForEventMock } = vi.hoisted(() => ({
  useAuthMock: vi.fn(),
  getAuthHooksMock: vi.fn(),
  invalidateForEventMock: vi.fn(),
}));
vi.mock('@/auth', () => ({ useAuth: useAuthMock }));
vi.mock('@/api', () => ({ getAuthHooks: getAuthHooksMock }));
vi.mock('@/query/invalidation.js', () => ({ invalidateForEvent: invalidateForEventMock }));

/** Minimal WebSocket stand-in — jsdom has no real implementation. Records
 * the constructed URL and lets the test push messages/trigger close. */
class MockWebSocket {
  static instances: MockWebSocket[] = [];
  url: string;
  onmessage: ((event: { data: string }) => void) | null = null;
  closed = false;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }
  close() {
    this.closed = true;
  }
}

function Harness() {
  useRealtime();
  return null;
}

function renderWithQueryClient(queryClient: QueryClient) {
  return render(
    <QueryClientProvider client={queryClient}>
      <Harness />
    </QueryClientProvider>,
  );
}

describe('useRealtime', () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    vi.stubGlobal('WebSocket', MockWebSocket);
    invalidateForEventMock.mockReset();
    getAuthHooksMock.mockReturnValue({ getAccessToken: () => 'a-token' });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function withStatus(status: AuthStatus) {
    useAuthMock.mockReturnValue({ status, founder: null, login: vi.fn(), logout: vi.fn() });
  }

  it('does not connect while unauthenticated or loading', () => {
    withStatus('unauthenticated');
    renderWithQueryClient(new QueryClient());
    expect(MockWebSocket.instances).toHaveLength(0);
  });

  it('connects with the current access token once authenticated', () => {
    withStatus('authenticated');
    renderWithQueryClient(new QueryClient());
    expect(MockWebSocket.instances).toHaveLength(1);
    expect(MockWebSocket.instances[0]!.url).toContain('token=a-token');
  });

  it('drives invalidation from event.type only -- payload is never read into any state', () => {
    withStatus('authenticated');
    renderWithQueryClient(new QueryClient());
    const socket = MockWebSocket.instances[0]!;

    socket.onmessage?.({
      data: JSON.stringify({
        type: 'journal.posted',
        payload: { entryId: 'e1', referenceNumber: 'JE-2026-000001' },
      }),
    });

    expect(invalidateForEventMock).toHaveBeenCalledTimes(1);
    // Called with the queryClient and the type string -- the payload
    // object itself never crosses into this call.
    expect(invalidateForEventMock.mock.calls[0]![1]).toBe('journal.posted');
  });

  it('a malformed message is ignored, not thrown', () => {
    withStatus('authenticated');
    renderWithQueryClient(new QueryClient());
    const socket = MockWebSocket.instances[0]!;

    expect(() => socket.onmessage?.({ data: 'not json' })).not.toThrow();
    expect(() => socket.onmessage?.({ data: JSON.stringify({ noType: true }) })).not.toThrow();
    expect(invalidateForEventMock).not.toHaveBeenCalled();
  });

  it('closes the socket when auth status leaves authenticated', () => {
    withStatus('authenticated');
    const { rerender } = renderWithQueryClient(new QueryClient());
    const socket = MockWebSocket.instances[0]!;
    expect(socket.closed).toBe(false);

    withStatus('unauthenticated');
    const queryClient = new QueryClient();
    rerender(
      <QueryClientProvider client={queryClient}>
        <Harness />
      </QueryClientProvider>,
    );

    expect(socket.closed).toBe(true);
  });
});
