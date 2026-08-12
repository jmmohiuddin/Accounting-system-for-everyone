import { useState } from 'react';
import {
  Banknote,
  BookOpen,
  CheckSquare,
  Clock,
  FileText,
  LayoutDashboard,
  ListTree,
  Menu,
  Moon,
  Package,
  PiggyBank,
  Receipt,
  Repeat,
  Settings as SettingsIcon,
  ShieldCheck,
  Sun,
  Tag,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { NavLink, Outlet } from 'react-router-dom';
import { Button } from '@/components/ui/button.js';
import { BrandLogo } from '@/components/brand/brand-logo.js';
import { cn } from '@/lib/utils.js';
import { useAuth } from '@/auth';
import { useTheme } from '@/providers';

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
}

/** Grouped so the sidebar reads as a handful of short, obvious sections
 * instead of one long flat list — a founder scanning for "where do I
 * record a vendor bill" should land on the right group by label alone. */
const NAV_GROUPS: { label: string; links: NavItem[] }[] = [
  { label: '', links: [{ to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true }] },
  {
    label: 'Ledger',
    links: [
      { to: '/journal', label: 'Journal', icon: BookOpen },
      { to: '/chart-of-accounts', label: 'Chart of Accounts', icon: ListTree },
      { to: '/money-accounts', label: 'Money Accounts', icon: Wallet },
      { to: '/reconciliation', label: 'Reconciliation', icon: CheckSquare },
    ],
  },
  {
    label: 'Business',
    links: [
      { to: '/clients', label: 'Clients', icon: Users },
      { to: '/vendors', label: 'Vendors', icon: Truck },
      { to: '/office-expenses', label: 'Office Expenses', icon: Receipt },
      { to: '/money-added', label: 'Money Added', icon: Banknote },
      { to: '/budgets', label: 'Budgets', icon: PiggyBank },
      { to: '/subscriptions', label: 'Subscriptions', icon: Repeat },
      { to: '/assets', label: 'Assets', icon: Package },
    ],
  },
  {
    label: 'Insights',
    links: [
      { to: '/reports', label: 'Reports', icon: FileText },
      { to: '/timeline', label: 'Timeline', icon: Clock },
      { to: '/tags', label: 'Tags', icon: Tag },
      { to: '/audit-trail', label: 'Audit Trail', icon: ShieldCheck },
    ],
  },
];

/**
 * Structural chrome only — nav, sign-out, theme toggle — never a business
 * screen. Every protected route renders inside this via `<Outlet />`.
 *
 * A left sidebar (2026-08-11 UI/UX cleanup, founder decision) replacing
 * the previous single-row, 16-link horizontal nav — grouped and scannable
 * on desktop, and the same single nav tree becomes an off-canvas drawer
 * on mobile (a hamburger toggle + slide-in panel) rather than a
 * horizontally-scrolling row of text. The sidebar markup always exists in
 * the DOM (never conditionally mounted) — only its position is toggled
 * via a transform — so there is exactly one copy of every nav link, not
 * a separate desktop/mobile duplicate to keep in sync.
 */
export function AppShell() {
  const { founder, logout } = useAuth();
  const { resolvedTheme, setTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col overflow-y-auto border-r border-border bg-card transition-transform duration-200 md:sticky md:top-0 md:h-screen md:translate-x-0 print:hidden',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="relative flex items-center justify-center gap-2 px-5 py-6">
          <div className="flex items-center gap-2">
            <BrandLogo variant="mark" className="h-12 w-12 shrink-0" />
            <span className="text-lg font-semibold">Nimikh</span>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="absolute right-3 top-3 md:hidden"
            aria-label="Close menu"
            onClick={() => setMobileOpen(false)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <nav className="flex flex-1 flex-col gap-5 px-3 pb-4">
          {NAV_GROUPS.map((group) => (
            <div key={group.label || 'root'} className="flex flex-col gap-1">
              {group.label && (
                <span className="px-3 pb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {group.label}
                </span>
              )}
              {group.links.map((link) => (
                <NavLink
                  key={link.to}
                  to={link.to}
                  end={link.end}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      'flex min-h-[44px] items-center gap-2.5 rounded-md px-3 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground',
                      isActive && 'bg-accent text-foreground',
                    )
                  }
                >
                  <link.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {link.label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="flex flex-col gap-1 border-t border-border px-3 py-3">
          <NavLink
            to="/settings"
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) =>
              cn(
                'flex min-h-[44px] items-center gap-2.5 rounded-md px-3 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground',
                isActive && 'bg-accent text-foreground',
              )
            }
          >
            <SettingsIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
            Settings
          </NavLink>
          <div className="flex items-center justify-between gap-2 px-3 pt-1">
            {founder && (
              <span className="truncate text-xs text-muted-foreground">{founder.name}</span>
            )}
            <div className="flex shrink-0 items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Toggle theme"
                onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
              >
                {resolvedTheme === 'dark' ? (
                  <Sun className="h-4 w-4" />
                ) : (
                  <Moon className="h-4 w-4" />
                )}
              </Button>
              <Button variant="outline" size="sm" onClick={() => void logout()}>
                Sign out
              </Button>
            </div>
          </div>
        </div>
      </aside>

      {mobileOpen && (
        <button
          type="button"
          aria-label="Close menu"
          className="fixed inset-0 z-30 bg-black/30 md:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-border px-4 py-3 md:hidden print:hidden">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open menu"
            onClick={() => setMobileOpen(true)}
          >
            <Menu className="h-5 w-5" />
          </Button>
          <BrandLogo variant="mark" className="h-6 w-6 shrink-0" />
          <span className="text-sm font-semibold">Nimikh</span>
        </header>
        <main className="flex-1">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
