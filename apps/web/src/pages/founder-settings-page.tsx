import { useState, type FormEvent } from 'react';
import { Info, LogOut, Scale, User } from 'lucide-react';
import QRCode from 'qrcode';
import { useAuth } from '@/auth';
import { ApiError } from '@/api';
import {
  useFounder,
  useFounderProfile,
  useMfaDisable,
  useMfaEnrollStart,
  useMfaEnrollVerify,
} from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Badge } from '@/components/ui/badge.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { formatMoney } from '@/lib/format-money.js';

/**
 * Two-factor authentication management (Architecture SEC-02). Reads
 * `mfaEnabled` via `useFounder` (not `useAuth().founder`) so it reflects
 * the latest state right after an enroll/disable mutation invalidates that
 * cache entry — `useAuth().founder` is only refreshed on the next login or
 * token refresh, which would make this section lag behind its own actions.
 */
function MfaSection({ founderId }: { founderId: string | undefined }) {
  const { data: founder } = useFounder(founderId);
  const enrollStart = useMfaEnrollStart();
  const enrollVerify = useMfaEnrollVerify(founderId);
  const disableMfa = useMfaDisable(founderId);

  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [enrollCode, setEnrollCode] = useState('');
  const [enrollError, setEnrollError] = useState<string | null>(null);

  const [disabling, setDisabling] = useState(false);
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [disableError, setDisableError] = useState<string | null>(null);

  function resetEnrollState() {
    setQrDataUrl(null);
    setSecret(null);
    setEnrollCode('');
    setEnrollError(null);
  }

  function resetDisableState() {
    setDisabling(false);
    setDisablePassword('');
    setDisableCode('');
    setDisableError(null);
  }

  async function handleStartEnroll() {
    setEnrollError(null);
    try {
      const result = await enrollStart.mutateAsync();
      setSecret(result.secret);
      setQrDataUrl(await QRCode.toDataURL(result.otpauthUrl));
    } catch (err) {
      setEnrollError(err instanceof ApiError ? err.message : 'Could not start enrollment.');
    }
  }

  async function handleConfirmEnroll(event: FormEvent) {
    event.preventDefault();
    setEnrollError(null);
    try {
      await enrollVerify.mutateAsync(enrollCode);
      resetEnrollState();
    } catch (err) {
      setEnrollError(err instanceof ApiError ? err.message : 'Could not verify that code.');
    }
  }

  async function handleDisable(event: FormEvent) {
    event.preventDefault();
    setDisableError(null);
    try {
      await disableMfa.mutateAsync({ password: disablePassword, code: disableCode });
      resetDisableState();
    } catch (err) {
      setDisableError(
        err instanceof ApiError ? err.message : 'Could not disable two-factor authentication.',
      );
    }
  }

  if (!founder) {
    return <Skeleton className="h-20 w-full" />;
  }

  return (
    <div className="space-y-4 border-t border-border pt-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-foreground">Two-factor authentication</p>
          <p className="text-sm text-muted-foreground">
            {founder.mfaEnabled
              ? 'A code from your authenticator app is required on every sign-in.'
              : 'Required for this account (Architecture SEC-02) — set it up from an authenticator app.'}
          </p>
        </div>
        <Badge variant={founder.mfaEnabled ? 'success' : 'warning'}>
          {founder.mfaEnabled ? 'Enabled' : 'Not set up'}
        </Badge>
      </div>

      {!founder.mfaEnabled && !qrDataUrl && (
        <Button onClick={() => void handleStartEnroll()} disabled={enrollStart.isPending}>
          {enrollStart.isPending ? 'Starting…' : 'Set up two-factor authentication'}
        </Button>
      )}

      {qrDataUrl && (
        <form
          className="space-y-3 rounded-md border border-border p-4"
          onSubmit={handleConfirmEnroll}
        >
          {enrollError && (
            <Alert variant="destructive">
              <AlertDescription>{enrollError}</AlertDescription>
            </Alert>
          )}
          <p className="text-sm text-muted-foreground">
            Scan this with your authenticator app, then enter the 6-digit code it shows.
          </p>
          <img src={qrDataUrl} alt="Two-factor authentication QR code" className="h-40 w-40" />
          {secret && (
            <p className="break-all text-xs text-muted-foreground">
              Can&apos;t scan? Enter this key manually: <span className="font-mono">{secret}</span>
            </p>
          )}
          <div className="space-y-2">
            <Label htmlFor="enroll-code">6-digit code</Label>
            <Input
              id="enroll-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={enrollCode}
              onChange={(e) => setEnrollCode(e.target.value.replace(/\D/g, ''))}
              required
            />
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={enrollVerify.isPending || enrollCode.length !== 6}>
              {enrollVerify.isPending ? 'Confirming…' : 'Confirm'}
            </Button>
            <Button type="button" variant="outline" onClick={resetEnrollState}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      {founder.mfaEnabled && !disabling && (
        <Button variant="outline" onClick={() => setDisabling(true)}>
          Disable two-factor authentication
        </Button>
      )}

      {founder.mfaEnabled && disabling && (
        <form className="space-y-3 rounded-md border border-border p-4" onSubmit={handleDisable}>
          {disableError && (
            <Alert variant="destructive">
              <AlertDescription>{disableError}</AlertDescription>
            </Alert>
          )}
          <p className="text-sm text-muted-foreground">
            Confirm with your password and a current code — a signed-in session alone isn&apos;t
            enough to turn this off.
          </p>
          <div className="space-y-2">
            <Label htmlFor="disable-password">Password</Label>
            <Input
              id="disable-password"
              type="password"
              autoComplete="current-password"
              value={disablePassword}
              onChange={(e) => setDisablePassword(e.target.value)}
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="disable-code">6-digit code</Label>
            <Input
              id="disable-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={disableCode}
              onChange={(e) => setDisableCode(e.target.value.replace(/\D/g, ''))}
              required
            />
          </div>
          <div className="flex gap-2">
            <Button type="submit" variant="destructive" disabled={disableMfa.isPending}>
              {disableMfa.isPending ? 'Disabling…' : 'Disable'}
            </Button>
            <Button type="button" variant="outline" onClick={resetDisableState}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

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
 *
 * Two-factor authentication (Architecture SEC-02) IS managed here — unlike
 * the password, it's a founder-initiated, self-service action with no
 * "who resets it if you forget" problem the CLI-only pattern exists to
 * avoid (recovery, if ever needed, is still CLI-only: `auth:reset-mfa`).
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

                <MfaSection founderId={founder.id} />
              </CardContent>
            </Card>
          </div>
        )}
      </QueryBoundary>
    </div>
  );
}
