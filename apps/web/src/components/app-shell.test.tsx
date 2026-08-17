import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppPeriodProvider, ModeProvider, RECORD_ROUTE, type Mode } from '@/mode';
import { installLocalStorageStub } from '@/mode/test-local-storage.js';
import { AppShell } from './app-shell.js';

const { useAuthMock, useThemeMock } = vi.hoisted(() => ({
  useAuthMock: vi.fn(),
  useThemeMock: vi.fn(),
}));
vi.mock('@/auth', async () => {
  const actual = await vi.importActual<typeof import('@/auth')>('@/auth');
  return { ...actual, useAuth: useAuthMock };
});
vi.mock('@/providers', async () => {
  const actual = await vi.importActual<typeof import('@/providers')>('@/providers');
  return { ...actual, useTheme: useThemeMock };
});

const setThemeMock = vi.fn();
const logoutMock = vi.fn();

function renderShell(mode: Mode = 'SIMPLE') {
  useAuthMock.mockReturnValue({
    founder: { id: 'f1', name: 'Abul Bashar Maruf' },
    logout: logoutMock,
  });
  useThemeMock.mockReturnValue({ resolvedTheme: 'light', setTheme: setThemeMock });
  return render(
    <ModeProvider userId="f1" initialMode={mode}>
      <AppPeriodProvider userId="f1">
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route element={<AppShell />}>
              <Route index element={<div>Dashboard Page</div>} />
              <Route path="settings" element={<div>Settings Page</div>} />
              <Route path="reports" element={<div>Reports Page</div>} />
              <Route path="journal/new" element={<div>Record Page</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AppPeriodProvider>
    </ModeProvider>,
  );
}

/**
 * The sidebar and the mobile tab bar are two `<nav>`s that deliberately
 * share destinations, so every "is this link here" assertion has to say
 * *which* nav it means. Scoping is the point of the query, not noise around
 * it: an unscoped `getByRole('link', { name: 'Dashboard' })` passing would
 * mean one of the two navs had disappeared.
 */
function sidebar() {
  return screen.getByRole('navigation', { name: 'Sections' });
}

function tabBar() {
  return screen.getByRole('navigation', { name: 'Primary' });
}

beforeEach(() => {
  installLocalStorageStub();
  setThemeMock.mockClear();
  logoutMock.mockClear();
});

describe('AppShell', () => {
  it('renders a "Settings" nav link pointing at /settings, not the old /founders path', () => {
    renderShell();
    expect(within(sidebar()).getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'href',
      '/settings',
    );
    expect(screen.queryByRole('link', { name: 'Founders' })).not.toBeInTheDocument();
  });

  it('renders every expected Simple-mode nav destination, with §13.2 wording', () => {
    renderShell('SIMPLE');
    const expected = [
      ['Dashboard', '/'],
      ['Where you keep money', '/money-accounts'],
      ['Bank matching', '/reconciliation'],
      ['Clients', '/clients'],
      ['Vendors', '/vendors'],
      ['Office Expenses', '/office-expenses'],
      ['Money Added', '/money-added'],
      ['Budgets', '/budgets'],
      ['Subscriptions', '/subscriptions'],
      ['Equipment', '/assets'],
      ['Reports', '/reports'],
      ['Timeline', '/timeline'],
      ['Tags', '/tags'],
    ];
    for (const [label, href] of expected) {
      expect(within(sidebar()).getByRole('link', { name: label })).toHaveAttribute('href', href);
    }
  });

  it('renders every expected Accounting-mode nav destination', () => {
    renderShell('ACCOUNTING');
    const expected = [
      ['Dashboard', '/'],
      ['Journal', '/journal'],
      ['Chart of Accounts', '/chart-of-accounts'],
      ['Money locations', '/money-accounts'],
      ['Reconciliation', '/reconciliation'],
      ['Assets', '/assets'],
      ['Reports', '/reports'],
      ['Timeline', '/timeline'],
      ['Tags', '/tags'],
      ['Audit Trail', '/audit-trail'],
    ];
    for (const [label, href] of expected) {
      expect(within(sidebar()).getByRole('link', { name: label })).toHaveAttribute('href', href);
    }
  });

  /** DD-02: "Header, always visible. In the menu it will not be discovered,
   * and G-05 depends on discovery." */
  it('puts the Mode Switch in the header — not in the account area of the sidebar', () => {
    const { container } = renderShell();
    const header = container.querySelector('header');
    expect(header).not.toBeNull();
    const group = screen.getByRole('radiogroup', { name: 'View mode' });
    expect(header!.contains(group)).toBe(true);
  });

  /** M-05: switching mode preserves the current screen. */
  it('stays on the same screen when the mode changes', async () => {
    const user = userEvent.setup();
    renderShell('SIMPLE');
    expect(screen.getByText('Dashboard Page')).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Accounting' }));

    expect(screen.getByText('Dashboard Page')).toBeInTheDocument();
    // …and the nav has re-labelled itself around the unchanged screen.
    expect(within(sidebar()).getByRole('link', { name: 'Money locations' })).toBeInTheDocument();
  });
});

/**
 * ══════════════════════════════════════════════════════════════════════
 *  §6.3 — the App Header.
 * ══════════════════════════════════════════════════════════════════════
 *
 * The spec names the header's contents exactly: "Logo · global search ·
 * period selector · mode switch · Record · account menu." Before this the
 * header held a hamburger, an `md:hidden` wordmark and the mode switch —
 * four of the six were missing and the logo was not persistent, which is
 * the one property §6.3 states about it ("the persistent product chrome").
 */
describe('App Header (§6.3)', () => {
  it('carries all six of the elements §6.3 names', () => {
    const { container } = renderShell();
    const header = container.querySelector('header')!;
    const inHeader = within(header);

    expect(inHeader.getByRole('link', { name: 'Nimikh — home' })).toBeInTheDocument();
    expect(inHeader.getByRole('button', { name: 'Search' })).toBeInTheDocument();
    expect(inHeader.getByLabelText('Period')).toBeInTheDocument();
    expect(inHeader.getByRole('radiogroup', { name: 'View mode' })).toBeInTheDocument();
    expect(inHeader.getByRole('button', { name: /Record/ })).toBeInTheDocument();
    expect(inHeader.getByRole('button', { name: 'Account' })).toBeInTheDocument();
  });

  /**
   * The logo used to be `md:hidden`, i.e. present only on the breakpoint
   * where the sidebar was absent. That is a mobile title bar, not product
   * chrome, and §6.3 asks for the opposite. jsdom applies no media queries,
   * so the only honest assertion is about the classes themselves.
   */
  it('keeps the logo visible at every breakpoint — it is chrome, not a mobile fallback', () => {
    const { container } = renderShell();
    const header = container.querySelector('header')!;
    const logoLink = within(header).getByRole('link', { name: 'Nimikh — home' });
    const mark = logoLink.querySelector('img')!;

    for (const element of [logoLink, mark]) {
      const hiding = [...element.classList].filter((name) => /(^|:)hidden$/.test(name));
      expect(hiding, `${element.tagName} hides the logo at some breakpoint`).toEqual([]);
    }
  });

  it('the period selector offers the five periods and remembers the choice', async () => {
    const user = userEvent.setup();
    renderShell();
    const select = screen.getByLabelText('Period') as HTMLSelectElement;

    expect([...select.options].map((o) => o.textContent)).toEqual([
      'This month',
      'Last month',
      'This quarter',
      'This year',
      'All time',
    ]);

    await user.selectOptions(select, 'THIS_YEAR');

    expect(select.value).toBe('THIS_YEAR');
    // Persisted per user and per business, the same rule mode follows —
    // a header preference that resets on every reload is not a preference.
    expect(localStorage.getItem('nfos.period:nimikh:f1')).toBe('THIS_YEAR');
  });

  it('the Record button goes to the record flow, and is named for the reader', async () => {
    const user = userEvent.setup();
    const { container } = renderShell('SIMPLE');
    const header = container.querySelector('header')!;

    await user.click(within(header).getByRole('button', { name: 'Record' }));
    expect(screen.getByText('Record Page')).toBeInTheDocument();
  });

  it('names the same Record destination "New entry" in Accounting mode', () => {
    const { container } = renderShell('ACCOUNTING');
    const header = container.querySelector('header')!;
    expect(within(header).getByRole('button', { name: 'New entry' })).toBeInTheDocument();
    expect(within(header).queryByRole('button', { name: 'Record' })).not.toBeInTheDocument();
  });

  /**
   * DD-02 again, from the other direction. The account menu is the obvious
   * place to put a mode switch and the spec forbids it by name, so the
   * assertion is that the menu is *open* and the switch is still not in it.
   */
  it('the account menu holds the account controls and never the mode switch', async () => {
    const user = userEvent.setup();
    renderShell();

    await user.click(screen.getByRole('button', { name: 'Account' }));
    const menu = screen.getByRole('dialog', { name: 'Account' });

    expect(within(menu).getByText('Abul Bashar Maruf')).toBeInTheDocument();
    expect(within(menu).queryByRole('radiogroup', { name: 'View mode' })).not.toBeInTheDocument();

    await user.click(within(menu).getByRole('button', { name: /Toggle theme/ }));
    expect(setThemeMock).toHaveBeenCalledWith('dark');
  });

  it('signs out from the account menu', async () => {
    const user = userEvent.setup();
    renderShell();

    await user.click(screen.getByRole('button', { name: 'Account' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'Account' })).getByRole('button', {
        name: /Sign out/,
      }),
    );

    expect(logoutMock).toHaveBeenCalled();
  });
});

/**
 * ══════════════════════════════════════════════════════════════════════
 *  §6.3 — the Command Palette, which existed and was never mounted.
 * ══════════════════════════════════════════════════════════════════════
 *
 * `command-palette.tsx` was complete and covered by its own suite,
 * including its ⌘K handler — and nothing rendered it. The shortcut is
 * registered by an effect *inside* the component, so an unmounted palette
 * is a shortcut that does not exist at runtime, which no component-level
 * test can catch. These assertions are about the mounting, not the palette.
 */
describe('Command Palette wiring', () => {
  it('opens on ⌘K, which does nothing at all unless the palette is mounted', async () => {
    const user = userEvent.setup();
    renderShell();

    expect(screen.queryByRole('combobox', { name: 'Search' })).not.toBeInTheDocument();
    await user.keyboard('{Meta>}k{/Meta}');
    expect(screen.getByRole('combobox', { name: 'Search' })).toBeInTheDocument();
  });

  it('opens on Ctrl-K for everyone not on a Mac', async () => {
    const user = userEvent.setup();
    renderShell();
    await user.keyboard('{Control>}k{/Control}');
    expect(screen.getByRole('combobox', { name: 'Search' })).toBeInTheDocument();
  });

  it('opens from the header search trigger — a shortcut is not an affordance', async () => {
    const user = userEvent.setup();
    renderShell();
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(screen.getByRole('combobox', { name: 'Search' })).toBeInTheDocument();
  });

  it('navigates to the chosen destination and closes', async () => {
    const user = userEvent.setup();
    renderShell();
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await user.type(screen.getByRole('combobox', { name: 'Search' }), 'Report');
    await user.click(screen.getByRole('option', { name: /Reports/ }));

    expect(screen.getByText('Reports Page')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Search' })).not.toBeInTheDocument();
  });

  /** V-01a extends to anything that lists destinations, including one the
   * user reaches by typing rather than by looking. */
  it('offers no Accounting-only destination in Simple mode', async () => {
    const user = userEvent.setup();
    renderShell('SIMPLE');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    const list = screen.getByRole('listbox', { name: 'Results' });

    expect(within(list).queryByRole('option', { name: /Journal/i })).not.toBeInTheDocument();
    expect(
      within(list).queryByRole('option', { name: /Chart of Accounts/i }),
    ).not.toBeInTheDocument();
    // Not vacuous: the same query in Accounting mode finds them.
    expect(within(list).getByRole('option', { name: /Record/ })).toBeInTheDocument();
  });

  it('does offer them in Accounting mode, so the check above tests removal', async () => {
    const user = userEvent.setup();
    renderShell('ACCOUNTING');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    const list = screen.getByRole('listbox', { name: 'Results' });

    expect(within(list).getByRole('option', { name: /Journal/ })).toBeInTheDocument();
  });
});

/**
 * ══════════════════════════════════════════════════════════════════════
 *  §15 — responsive navigation.
 * ══════════════════════════════════════════════════════════════════════
 *
 * jsdom does not evaluate media queries, so a breakpoint claim can only be
 * asserted as the class that carries it. That is worth doing anyway: the
 * failure these guard against is not "the CSS computed wrongly", it is
 * "nobody wrote the mobile tab bar at all" and "the sidebar's only
 * breakpoint was `md`", both of which a class assertion catches exactly.
 */
describe('Responsive navigation (§15)', () => {
  it('has a bottom tab bar — Dashboard · Record · Reports · More — fixed to the bottom edge', () => {
    renderShell('SIMPLE');
    const bar = tabBar();

    expect(bar.className).toMatch(/\bfixed\b/);
    expect(bar.className).toMatch(/\bbottom-0\b/);
    // Mobile only: above 640 the rail is on screen and the tabs would be a
    // second copy of it.
    expect(bar.className).toMatch(/\bsm:hidden\b/);

    expect(within(bar).getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/');
    expect(within(bar).getByRole('link', { name: 'Record' })).toHaveAttribute('href', RECORD_ROUTE);
    expect(within(bar).getByRole('link', { name: 'Reports' })).toHaveAttribute('href', '/reports');
    expect(within(bar).getByRole('button', { name: 'More' })).toBeInTheDocument();
  });

  /** §15 gives the drawer the sidebar-as-sheet role, not the primary-nav
   * role. "More" is the one thing that opens it. */
  it('More opens the sidebar sheet rather than being a destination of its own', async () => {
    const user = userEvent.setup();
    const { container } = renderShell();
    const aside = container.querySelector('aside')!;

    expect(aside.className).toMatch(/-translate-x-full/);
    await user.click(within(tabBar()).getByRole('button', { name: 'More' }));
    expect(aside.className).toMatch(/(?<!-)translate-x-0/);
  });

  /**
   * §15 tablet: "Sidebar collapses to icons." The shell previously jumped
   * from a full-width off-canvas drawer straight to a 256px labelled
   * sidebar at `md`, with no icon treatment at any width.
   */
  it('collapses the sidebar to an icon rail between 640 and 1024', () => {
    const { container } = renderShell();
    const aside = container.querySelector('aside')!;

    expect(aside.className).toMatch(/\bsm:w-16\b/);
    expect(aside.className).toMatch(/\blg:w-64\b/);
    expect(aside.className).toMatch(/\bsm:sticky\b/);
  });

  /** A rail may drop the *ink* of a label but never its accessible name —
   * A-02, and a screen-reader user at tablet width is still reading a nav. */
  it('keeps every rail label in the accessibility tree', () => {
    renderShell();
    const link = within(sidebar()).getByRole('link', { name: 'Reports' });
    const label = link.querySelector('span')!;

    expect(label.className).toMatch(/\bsm:sr-only\b/);
    expect(label.className).toMatch(/\blg:not-sr-only\b/);
    expect(label.className).not.toMatch(/(^|\s)hidden(\s|$)/);
  });
});
