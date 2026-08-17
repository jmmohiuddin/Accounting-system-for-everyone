import { useMemo, useState } from 'react';
import {
  LogOut,
  MoreHorizontal,
  Moon,
  Search,
  Settings as SettingsIcon,
  Sun,
  User,
  X,
} from 'lucide-react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button.js';
import { CommandPalette, type CommandPaletteItem } from '@/components/ui/command-palette.js';
import { Popover } from '@/components/ui/popover.js';
import { Select } from '@/components/ui/select.js';
import { BrandLogo } from '@/components/brand/brand-logo.js';
import { cn } from '@/lib/utils.js';
import { useAuth } from '@/auth';
import {
  APP_PERIODS,
  APP_PERIOD_LABELS,
  ModeSwitch,
  buildBottomTabs,
  buildNavGroups,
  buildRecordItem,
  useAppPeriod,
  useMode,
  type AppPeriod,
  type Mode,
} from '@/mode';
import { useTheme } from '@/providers';

/**
 * Structural chrome only — nav, header, sign-out, theme toggle — never a
 * business screen. Every protected route renders inside this via `<Outlet />`.
 *
 * ── The App Header (§6.3) ───────────────────────────────────────────────
 *
 * §6.3 specifies it by contents: "Logo · global search · period selector ·
 * mode switch · Record · account menu. Present on every screen except the
 * pre-setup onboarding steps." All six are here, and the header spans the
 * full width above the sidebar rather than sitting beside it, because a
 * logo that disappears above 768px is not "the persistent product chrome" —
 * it is a mobile title bar with extra steps.
 *
 * The header **wraps to two rows below `sm`** rather than duplicating
 * controls per breakpoint. There is exactly one search trigger, one period
 * selector, one mode switch and one account menu in the DOM at every width;
 * `order-*` moves them between the rows. A second copy behind a media query
 * is how two controls end up disagreeing, and it doubles every accessible
 * name for anyone navigating by role.
 *
 * ── Navigation, by breakpoint (§15) ─────────────────────────────────────
 *
 * §15 assigns three different jobs to three different widths, and the shell
 * had only ever implemented one of them (the drawer, at every width below
 * 768px, as *primary* navigation).
 *
 * - **< 640 — bottom tab bar.** Dashboard · Record · Reports · More, fixed
 *   to the bottom edge. The drawer is demoted to what §15 actually assigns
 *   it: "Sidebar becomes a sheet", opened by **More**. That is why there is
 *   no hamburger in the header any more — it and More would be the same
 *   control twice, and the bottom edge is where a thumb already is.
 * - **640–1024 — icon rail.** "Sidebar collapses to icons." The labels are
 *   `sr-only` rather than deleted, so every link keeps its accessible name
 *   (A-02) and a screen-reader user at tablet width hears the same nav a
 *   desktop user reads.
 * - **> 1024 — full sidebar**, labels and group headings visible.
 *
 * ── Mode (Document 8 §2) ────────────────────────────────────────────────
 *
 * **The header carries the Mode Switch, at every breakpoint** — DD-02:
 * "Header, always visible. In the menu it will not be discovered, and G-05
 * depends on discovery." It is deliberately NOT in the account menu below,
 * which is exactly where DD-02 says it must not go.
 *
 * **The sidebar, the tab bar and the palette are all built per mode** by
 * `buildNavGroups()` / `buildBottomTabs()` — V-01a, because a nav reading
 * "Journal · Chart of accounts" breaks V-01 on every screen at once. Links
 * absent in a mode are never constructed, so nothing tabbable, announceable
 * or copyable is left behind (V-01b). The nav model itself lives in
 * `src/mode/navigation.ts`; this file only renders it.
 */

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'flex min-h-[44px] items-center gap-2.5 rounded-md px-3 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground',
    // The rail centres its icons; the sheet and the full sidebar do not.
    'sm:justify-center lg:justify-start',
    isActive && 'bg-accent text-foreground',
  );

/** Visible in the sheet and in the full sidebar; the accessible name, and
 * nothing else, in the 640–1024 rail. */
const navLabelClass = 'sm:sr-only lg:not-sr-only';

/**
 * The palette's items are the navigation, in the current mode's vocabulary
 * — so V-01a covers the palette for free, and a destination that is hidden
 * in Simple mode cannot be reached by typing its name either. Anything
 * richer (customers, entries, reports by name) is a server search, owned by
 * whoever owns that endpoint; this is the floor, not the ceiling.
 */
function buildPaletteItems(mode: Mode): CommandPaletteItem[] {
  const record = buildRecordItem(mode);
  return [
    { id: record.to, label: record.label, group: 'Record', icon: record.icon },
    ...buildNavGroups(mode).flatMap((group) =>
      group.links.map((link) => ({
        id: link.to,
        label: link.label,
        group: group.label || 'Go to',
        icon: link.icon,
      })),
    ),
    { id: '/settings', label: 'Settings', group: 'Go to', icon: SettingsIcon },
  ];
}

export function AppShell() {
  const { founder, logout } = useAuth();
  const { resolvedTheme, setTheme } = useTheme();
  const { mode } = useMode();
  const { period, setPeriod } = useAppPeriod();
  const navigate = useNavigate();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  const navGroups = buildNavGroups(mode);
  const record = buildRecordItem(mode);
  const bottomTabs = buildBottomTabs(mode);

  // Memoised on `mode` alone: a fresh array on every render would make the
  // palette recompute and reset its highlighted row each time the shell
  // re-renders, which is a real bug while the palette is open.
  const paletteItems = useMemo<CommandPaletteItem[]>(() => buildPaletteItems(mode), [mode]);

  function go(to: string) {
    setSearchOpen(false);
    setSheetOpen(false);
    navigate(to);
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header
        className={cn(
          'sticky top-0 z-30 flex flex-wrap items-center gap-2 border-b border-border bg-background px-3 py-2 print:hidden',
          'sm:h-14 sm:flex-nowrap sm:px-4 sm:py-0',
        )}
      >
        {/* §6.3 "Logo" — persistent chrome, not a mobile-only title bar. */}
        <NavLink
          to="/"
          end
          className="order-1 flex shrink-0 items-center gap-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          aria-label="Nimikh — home"
        >
          <BrandLogo variant="mark" className="h-7 w-7 shrink-0" />
          <span className="hidden text-sm font-semibold sm:inline">Nimikh</span>
        </NavLink>

        {/* §6.3 "global search". The palette below owns ⌘K; this is the
            same thing for everyone who does not know that (A-05 in
            spirit — a shortcut is not an affordance). */}
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          aria-label="Search"
          aria-keyshortcuts="Meta+K Control+K"
          className={cn(
            'order-2 flex h-11 min-w-0 flex-1 items-center gap-2 rounded-md border border-border bg-card px-3 text-sm text-muted-foreground',
            'hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
            'sm:max-w-xs',
          )}
        >
          <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="hidden truncate md:inline">Search</span>
          <kbd className="ml-auto hidden shrink-0 rounded border border-border px-1.5 py-0.5 text-xs md:inline">
            ⌘K
          </kbd>
        </button>

        {/* Account menu — row 1 on a phone (thumb reaches the top-right),
            last in the row everywhere else. */}
        <span className="order-3 shrink-0 sm:order-7">
          <Popover
            label="Account"
            triggerAriaLabel="Account"
            triggerClassName="h-11 w-11 justify-center rounded-md border border-border bg-card"
            className="w-56"
            trigger={<User className="h-4 w-4" aria-hidden="true" />}
          >
            <div className="flex flex-col gap-1">
              {founder && (
                <span className="truncate px-2 pb-1 text-sm font-medium">{founder.name}</span>
              )}
              <button
                type="button"
                className="flex min-h-[44px] items-center gap-2 rounded-md px-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
                onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
              >
                {resolvedTheme === 'dark' ? (
                  <Sun className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Moon className="h-4 w-4" aria-hidden="true" />
                )}
                Toggle theme
              </button>
              <button
                type="button"
                className="flex min-h-[44px] items-center gap-2 rounded-md px-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
                onClick={() => void logout()}
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Sign out
              </button>
            </div>
          </Popover>
        </span>

        {/* The line break that makes the header two rows below `sm` without
            a second copy of anything. */}
        <span aria-hidden="true" className="order-4 w-full sm:hidden" />

        {/* §6.3 "period selector". Native `<select>` per §6.1 — keyboard and
            mobile behaviour from the browser. */}
        <label className="order-5 shrink-0 sm:order-4 sm:ml-auto">
          <span className="sr-only">Period</span>
          <Select
            value={period}
            onChange={(event) => setPeriod(event.target.value as AppPeriod)}
            className="h-11 w-36"
          >
            {APP_PERIODS.map((option) => (
              <option key={option} value={option}>
                {APP_PERIOD_LABELS[option]}
              </option>
            ))}
          </Select>
        </label>

        {/* DD-02: the switch lives here and only here — never in the
            account menu, where it would not be found. */}
        <ModeSwitch className="order-6 ml-auto shrink-0 sm:order-5 sm:ml-0" />

        {/* §6.3 "Record". Hidden below `sm` because the bottom tab bar
            carries it there — one affordance per breakpoint, not two. */}
        <Button
          className="order-7 hidden shrink-0 sm:order-6 sm:inline-flex"
          onClick={() => go(record.to)}
        >
          <record.icon className="mr-2 h-4 w-4" aria-hidden="true" />
          {record.label}
        </Button>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside
          className={cn(
            'fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col overflow-y-auto border-r border-border bg-card transition-transform duration-200 print:hidden',
            // 640–1024: the rail (§15 "Sidebar collapses to icons").
            // >1024: the full sidebar. It stops being a fixed overlay at
            // `sm`, which is also where the sheet stops existing.
            'sm:sticky sm:top-14 sm:z-20 sm:h-[calc(100vh-3.5rem)] sm:w-16 sm:translate-x-0 lg:w-64',
            sheetOpen ? 'translate-x-0' : '-translate-x-full',
          )}
        >
          {/* The sheet needs its own dismiss; the rail and the sidebar are
              never dismissible, so this exists only below `sm`. */}
          <div className="flex justify-end px-3 pt-3 sm:hidden">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close menu"
              onClick={() => setSheetOpen(false)}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>

          <nav aria-label="Sections" className="flex flex-1 flex-col gap-5 px-3 py-4">
            {navGroups.map((group) => (
              <div key={group.key} className="flex flex-col gap-1">
                {group.label && (
                  <span className="block px-3 pb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground sm:hidden lg:block">
                    {group.label}
                  </span>
                )}
                {group.links.map((link) => (
                  <NavLink
                    key={link.to}
                    to={link.to}
                    end={link.end}
                    onClick={() => setSheetOpen(false)}
                    className={navLinkClass}
                  >
                    <link.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className={navLabelClass}>{link.label}</span>
                  </NavLink>
                ))}
              </div>
            ))}

            {/* Anchored to the bottom of the nav rather than living in a
                separate footer: the footer used to hold the account
                controls too, and those are now in the header's account
                menu where §6.3 puts them. */}
            <NavLink
              to="/settings"
              onClick={() => setSheetOpen(false)}
              className={(state) => cn('mt-auto', navLinkClass(state))}
            >
              <SettingsIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className={navLabelClass}>Settings</span>
            </NavLink>
          </nav>
        </aside>

        {sheetOpen && (
          <button
            type="button"
            aria-label="Close menu"
            className="fixed inset-0 z-30 bg-black/30 sm:hidden"
            onClick={() => setSheetOpen(false)}
          />
        )}

        {/* `pb-16` clears the bottom tab bar, which is fixed and therefore
            out of flow — without it the last row of every list on a phone
            sits underneath the tabs. */}
        <main className="min-w-0 flex-1 pb-16 sm:pb-0">
          <Outlet />
        </main>
      </div>

      {/* §15 mobile: "Bottom tab bar: Dashboard · Record · Reports · More." */}
      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-30 flex border-t border-border bg-card sm:hidden print:hidden"
      >
        {bottomTabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.end}
            className={({ isActive }) =>
              cn(
                'flex min-h-[56px] flex-1 flex-col items-center justify-center gap-1 px-1 text-xs font-medium text-muted-foreground',
                isActive && 'text-foreground',
              )
            }
          >
            <tab.icon className="h-5 w-5" aria-hidden="true" />
            <span className="truncate">{tab.label}</span>
          </NavLink>
        ))}
        {/* Not a destination — it opens the sidebar sheet, which is the
            role §15 gives the drawer. */}
        <button
          type="button"
          aria-label="More"
          aria-expanded={sheetOpen}
          onClick={() => setSheetOpen(true)}
          className="flex min-h-[56px] flex-1 flex-col items-center justify-center gap-1 px-1 text-xs font-medium text-muted-foreground"
        >
          <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
          <span>More</span>
        </button>
      </nav>

      {/* §6.3 Command Palette. It was fully built and fully tested and
          mounted nowhere, so ⌘K did not exist at runtime — the shortcut
          handler lives inside the component, so an unmounted palette is a
          shortcut that never registers. */}
      <CommandPalette
        open={searchOpen}
        onOpenChange={setSearchOpen}
        items={paletteItems}
        onSelect={(item) => go(item.id)}
      />
    </div>
  );
}
