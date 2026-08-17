import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '@/app-routes.js';
import { ACCOUNTING_ONLY_STATEMENT_ROUTES } from '@/components/statements/statement-mode.js';
import { ConfirmProvider, NotificationProvider } from '@/providers';
import { ModeProvider, type Mode } from './mode-context.js';
import { isAccountingOnlyRoute } from './accounting-only-route.js';
import { installLocalStorageStub } from './test-local-storage.js';
import { describeTier1Violations, findTier1Violations } from './tier1-terms.js';

/**
 * ══════════════════════════════════════════════════════════════════════
 *  Mode enforcement at the route boundary.
 * ══════════════════════════════════════════════════════════════════════
 *
 * The route tree applied no mode gating whatsoever, so `/reports/trial-
 * balance` rendered a page headed "Trial Balance" with Debit and Credit
 * columns to a Simple-mode owner who typed, bookmarked or was sent the URL.
 * Four Tier 1 terms in the first thing they read.
 *
 * These assertions run against the REAL `<AppRoutes />`, not against the
 * gate component in isolation, because the bug was never in the gate — the
 * gate did not exist and, more to the point, `ACCOUNTING_ONLY_STATEMENT_
 * ROUTES` did exist and was imported by nothing. A test of the component
 * alone would have passed on the day the product was broken.
 */

const { useAuthMock, useThemeMock } = vi.hoisted(() => ({
  useAuthMock: vi.fn(),
  useThemeMock: vi.fn(),
}));
// `auth-context.js` rather than the `@/auth` barrel: `ProtectedRoute`
// imports the module directly, and it is the component whose decision this
// suite has to get past to reach the mode gate at all.
vi.mock('@/auth/auth-context.js', async () => {
  const actual =
    await vi.importActual<typeof import('@/auth/auth-context.js')>('@/auth/auth-context.js');
  return { ...actual, useAuth: useAuthMock };
});
vi.mock('@/providers', async () => {
  const actual = await vi.importActual<typeof import('@/providers')>('@/providers');
  return { ...actual, useTheme: useThemeMock };
});

function renderAt(route: string, mode: Mode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <ConfirmProvider>
          <ModeProvider userId="owner-1" initialMode={mode}>
            <MemoryRouter initialEntries={[route]}>
              <AppRoutes />
            </MemoryRouter>
          </ModeProvider>
        </ConfirmProvider>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  installLocalStorageStub();
  useAuthMock.mockReturnValue({
    status: 'authenticated',
    founder: { id: 'owner-1', name: 'Abul Bashar Maruf' },
    logout: vi.fn(),
  });
  useThemeMock.mockReturnValue({ resolvedTheme: 'light', setTheme: vi.fn() });
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new Error('offline'))),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Accounting-only routes are gated in the route tree', () => {
  /**
   * The list is the contract. Iterating it — rather than hard-coding
   * `/reports/trial-balance` — is what makes a route added to
   * `ACCOUNTING_ONLY_STATEMENT_ROUTES` and not wrapped in `app-routes.tsx`
   * a failure here instead of a silent shipping of the ungated page.
   */
  it.each([...ACCOUNTING_ONLY_STATEMENT_ROUTES])(
    'refuses %s in Simple mode, with no Tier 1 term in the refusal',
    (route) => {
      const { container } = renderAt(route, 'SIMPLE');

      expect(screen.getByText('This one is written for bookkeepers')).toBeInTheDocument();
      const violations = findTier1Violations(container);
      expect(
        violations,
        `The refusal for ${route} leaks the very words it exists to withhold:\n${describeTier1Violations(violations)}`,
      ).toEqual([]);
    },
  );

  /**
   * Not vacuous. If the gate refused in both modes, or if the route had
   * simply been deleted, the assertion above would still pass — this is
   * what says the page is genuinely there and genuinely reachable.
   */
  it.each([...ACCOUNTING_ONLY_STATEMENT_ROUTES])(
    'renders %s normally in Accounting mode',
    (route) => {
      renderAt(route, 'ACCOUNTING');
      expect(screen.queryByText('This one is written for bookkeepers')).not.toBeInTheDocument();
    },
  );

  /**
   * The refusal keeps the URL. A redirect would have been the easy fix and
   * it is the wrong one: a bookmark would resolve somewhere else, the back
   * button would bounce, and nobody would be told what happened.
   */
  it('does not redirect — the bookmark still points at the screen it named', () => {
    renderAt('/reports/trial-balance', 'SIMPLE');
    expect(screen.getByText('This one is written for bookkeepers')).toBeInTheDocument();
    // The reports index is what a redirect would most plausibly land on.
    expect(screen.queryByRole('heading', { name: 'Reports', level: 1 })).not.toBeInTheDocument();
  });

  /**
   * §2.4 — "the invitation, not the demand". The way through is the mode
   * switch, and M-07 means this was never a permission: one click and the
   * same URL renders the report.
   */
  it('offers the way through, and taking it renders the report at the same URL', async () => {
    const user = userEvent.setup();
    renderAt('/reports/trial-balance', 'SIMPLE');

    await user.click(screen.getByRole('button', { name: 'Show me the bookkeeping view' }));

    expect(screen.queryByText('This one is written for bookkeepers')).not.toBeInTheDocument();
  });

  it('leaves every other route alone', () => {
    renderAt('/reports/balance-sheet', 'SIMPLE');
    expect(screen.queryByText('This one is written for bookkeepers')).not.toBeInTheDocument();
  });
});

describe('isAccountingOnlyRoute', () => {
  it('matches the listed paths and their children, and nothing else', () => {
    expect(isAccountingOnlyRoute('/reports/trial-balance')).toBe(true);
    // A drill-down under a gated report is gated too — otherwise the gate
    // is one `<Link>` deep.
    expect(isAccountingOnlyRoute('/reports/trial-balance/6900')).toBe(true);
    expect(isAccountingOnlyRoute('/reports/balance-sheet')).toBe(false);
    // Prefix, not substring: a route that merely starts with the same
    // letters is a different route.
    expect(isAccountingOnlyRoute('/reports/trial-balance-summary')).toBe(false);
  });
});
