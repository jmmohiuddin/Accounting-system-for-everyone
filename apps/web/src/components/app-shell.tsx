import { Moon, Sun } from 'lucide-react';
import { NavLink, Outlet } from 'react-router-dom';
import { Button } from '@/components/ui/button.js';
import { cn } from '@/lib/utils.js';
import { useAuth } from '@/auth';
import { useTheme } from '@/providers';

const NAV_LINKS = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/journal', label: 'Journal' },
  { to: '/timeline', label: 'Timeline' },
  { to: '/founders', label: 'Founders' },
  { to: '/money-accounts', label: 'Money Accounts' },
  { to: '/reports', label: 'Reports' },
];

/**
 * Structural chrome only — nav, sign-out, theme toggle — never a business
 * screen. Every protected route renders inside this via `<Outlet />`.
 */
export function AppShell() {
  const { founder, logout } = useAuth();
  const { resolvedTheme, setTheme } = useTheme();

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="flex items-center justify-between border-b border-border px-6 py-3">
        <nav className="flex items-center gap-4">
          {NAV_LINKS.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              end={link.end}
              className={({ isActive }) =>
                cn(
                  'text-sm font-medium text-muted-foreground hover:text-foreground',
                  isActive && 'text-foreground',
                )
              }
            >
              {link.label}
            </NavLink>
          ))}
        </nav>
        <div className="flex items-center gap-3">
          {founder && <span className="text-sm text-muted-foreground">{founder.name}</span>}
          <Button
            variant="ghost"
            size="icon"
            aria-label="Toggle theme"
            onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
          >
            {resolvedTheme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
          <Button variant="outline" size="sm" onClick={() => void logout()}>
            Sign out
          </Button>
        </div>
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
    </div>
  );
}
