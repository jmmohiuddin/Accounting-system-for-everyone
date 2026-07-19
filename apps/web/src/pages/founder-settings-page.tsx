import { Info, LogOut, Scale, User } from 'lucide-react';
import { useAuth } from '@/auth';
import { useFounderProfile } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card.js';
import { Button } from '@/components/ui/button.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { formatMoney } from '@/lib/format-money.js';

function SettingsSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Settings">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}

/**
 * Read-only founder profile and account settings — not an admin panel.
 * Always about the currently signed-in founder, never a directory of both
 * founders (the Dashboard's Founder Equity widget already covers that
 * side-by-side view). Every equity figure is the backend's own Balance
 * Engine output via `useFounderProfile`, the exact same source and plain-
 * language labels ("My Capital" / "My Profit" / "What I Actually Own") as
 * the Dashboard widget — nothing here computes a balance of its own.
 *
 * Profile editing and password change are not offered: the backend has no
 * founder-update endpoint (Founder identity is seeded once, no create/
 * update/archive path), and passwords are set only via a local CLI, never
 * an API endpoint, by deliberate architectural decision (see
 * docs/governance/DECISIONS.md, "Passwords are set only via a local CLI").
 */
export function FounderSettingsPage() {
  const { founder, logout } = useAuth();
  const { data: profile, isLoading, isError, error } = useFounderProfile(founder?.id);

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">Your profile and account settings.</p>
      </div>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<SettingsSkeleton />}
      >
        {founder && (
          <div className="space-y-6">
            <Card>
              <CardHeader className="flex flex-row items-center gap-3 space-y-0">
                <div className="rounded-md bg-muted p-2">
                  <User className="h-5 w-5 text-foreground" aria-hidden="true" />
                </div>
                <CardTitle className="text-base">Profile</CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="flex items-center justify-between">
                  <dt className="text-sm text-muted-foreground">Name</dt>
                  <dd className="text-sm font-medium text-foreground">{founder.name}</dd>
                </dl>
              </CardContent>
            </Card>

            {profile && (
              <Card>
                <CardHeader className="flex flex-row items-center gap-3 space-y-0">
                  <div className="rounded-md bg-muted p-2">
                    <Scale className="h-5 w-5 text-foreground" aria-hidden="true" />
                  </div>
                  <CardTitle className="text-base">Equity Summary</CardTitle>
                </CardHeader>
                <CardContent>
                  <dl className="space-y-2">
                    <div className="flex items-center justify-between">
                      <dt className="text-sm text-muted-foreground">My Capital</dt>
                      <dd className="tabular-nums text-sm font-medium text-foreground">
                        {formatMoney(profile.capitalBalance)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between">
                      <dt className="text-sm text-muted-foreground">My Profit</dt>
                      <dd className="tabular-nums text-sm font-medium text-foreground">
                        {formatMoney(profile.profitShareBalance)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between border-t border-border pt-2">
                      <dt className="text-sm font-medium text-foreground">What I Actually Own</dt>
                      <dd className="tabular-nums text-sm font-semibold text-foreground">
                        {formatMoney(profile.totalEquity)}
                      </dd>
                    </div>
                  </dl>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader className="flex flex-row items-center gap-3 space-y-0">
                <div className="rounded-md bg-muted p-2">
                  <LogOut className="h-5 w-5 text-foreground" aria-hidden="true" />
                </div>
                <CardTitle className="text-base">Account &amp; Security</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <Alert>
                  <Info className="h-4 w-4" aria-hidden="true" />
                  <AlertTitle>Password changes</AlertTitle>
                  <AlertDescription>
                    Passwords aren&apos;t changed from within the app. Ask whoever manages the
                    server to run the password-reset command for you.
                  </AlertDescription>
                </Alert>
                <Button variant="outline" onClick={() => void logout()}>
                  <LogOut className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  Sign out
                </Button>
              </CardContent>
            </Card>
          </div>
        )}
      </QueryBoundary>
    </div>
  );
}
