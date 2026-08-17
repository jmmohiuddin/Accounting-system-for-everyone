import { AlertTriangle, BellRing, CheckCircle2, Info, ShieldCheck } from 'lucide-react';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Badge, type BadgeProps } from '@/components/ui/badge.js';
import { Button } from '@/components/ui/button.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { formatStatementTimestamp } from '@/components/statements/statement-format.js';
import { useAcknowledgeAlert, useAlerts } from '@/query/hooks/use-alerts.js';
import { useFounders } from '@/query/hooks/use-founders.js';
import { useVerificationReport } from '@/query/hooks/use-verification.js';
import type { AlertDto, AlertStatus } from '@/api/endpoints/alerts.js';
import type {
  VerificationCheckStatus,
  VerificationFindingDto,
} from '@/api/endpoints/verification.js';

/**
 * "Are my books OK?" — FR-192, FR-193.
 *
 * The Verification Engine has run since Phase 1A and has only ever been
 * reachable from a command line. This page is the first time the person
 * whose money it is can ask the question and get an answer.
 *
 * ── Every word on the screen (V-01) ────────────────────────────────────
 *
 * This is reachable in Simple mode, so no Tier 1 term appears anywhere on
 * it — not in the heading, not in a status word, not in the loading state,
 * not in the failure state. The findings' own prose is written by the
 * backend to the same rule and is rendered verbatim; the service has a test
 * that sweeps it for jargon, and re-wording it here would put a second,
 * unswept copy of that prose in the product.
 *
 * One honest caveat, recorded rather than papered over: when the engine
 * grows a check the backend's wording table has not caught up with, the
 * service deliberately degrades to the engine's own internal name and
 * message rather than hiding the finding. That is the right call — a
 * dropped check would make a clean report claim something it never
 * verified — but it means an un-worded check could put engine vocabulary on
 * this page. The fix belongs in the wording table, not in a filter here,
 * because a filter here would hide the finding all over again.
 *
 * ── The limitations are not a footnote ─────────────────────────────────
 *
 * `limitations` renders on every result, pass included. AC-078 says some
 * mistakes are structurally invisible to these checks and FR-63 requires
 * the product to say so. A clean report that implied more than it proved
 * would be worse than no report, because it would be believed.
 */

const STATUS_WORD: Record<VerificationCheckStatus, string> = {
  PASS: 'Passed',
  WARNING: 'Worth a look',
  FAIL: 'Needs fixing',
};

/** D6 / A-03: the colour never carries the meaning on its own — every
 * badge below renders its word, and every icon is decorative. */
const STATUS_VARIANT: Record<VerificationCheckStatus, NonNullable<BadgeProps['variant']>> = {
  PASS: 'success',
  WARNING: 'warning',
  FAIL: 'destructive',
};

const STATUS_ICON = {
  PASS: CheckCircle2,
  WARNING: AlertTriangle,
  FAIL: AlertTriangle,
} as const;

/**
 * ══════════════════════════════════════════════════════════════════════
 *  Alerts (FR-194) — and why they are on THIS page.
 * ══════════════════════════════════════════════════════════════════════
 *
 * An alert's own `actionHref` is `/verification`. It is written that way
 * because the only useful next step after "a safety check on your books
 * failed" is reading which one — so this is the screen a founder is already
 * being sent to, from the dashboard panel, from a notification, and one day
 * from an email.
 *
 * Putting the acknowledgement here rather than on an alerts screen of its
 * own is therefore not a shortcut. A separate screen would list the same
 * failure the panel and the report below already state, and would ask the
 * reader to press "Seen" somewhere other than where they went to see it.
 *
 * ── Why "Seen" is a real button and not a dismiss ──────────────────────
 *
 * Acknowledging silences that failure's fingerprint on the server until the
 * check passes and fails again. It does not clear the dashboard panel and
 * does not change a single figure, because the check still fails — an
 * acknowledged alert that made the warning disappear would be a dismiss
 * button pretending to be a fix. What it buys is that the same problem
 * stops shouting every night, which is the only thing standing between an
 * alerting channel and wallpaper.
 *
 * ── Why resolved alerts stay on screen ─────────────────────────────────
 *
 * The whole argument for a durable record is somebody arriving on Monday
 * asking what fired over the weekend. An alert that vanished the moment it
 * was fixed would answer that question with silence, and a founder cannot
 * tell "nothing happened" from "something happened and I was not here".
 */

const ALERT_STATUS_WORD: Record<AlertStatus, string> = {
  OPEN: 'Not yet seen',
  ACKNOWLEDGED: 'Seen',
  RESOLVED: 'Fixed since',
};

/** D6 / A-03: the colour never carries the meaning alone — every badge
 * renders its word. */
const ALERT_STATUS_VARIANT: Record<AlertStatus, NonNullable<BadgeProps['variant']>> = {
  OPEN: 'destructive',
  ACKNOWLEDGED: 'secondary',
  RESOLVED: 'success',
};

function AlertCard({
  alert,
  acknowledgedByName,
  onAcknowledge,
  isAcknowledging,
}: {
  alert: AlertDto;
  /** Null when the name cannot be resolved — see the caller. */
  acknowledgedByName: string | null;
  onAcknowledge: () => void;
  isAcknowledging: boolean;
}) {
  return (
    <li className="rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 className="text-sm font-semibold text-foreground">{alert.title}</h3>
        <Badge variant={ALERT_STATUS_VARIANT[alert.status]}>
          {ALERT_STATUS_WORD[alert.status]}
        </Badge>
      </div>

      {/* Written by the server and rendered verbatim. Re-wording it here
          would put a second, unswept copy of a serious message in the
          product, and would let this screen and a future email describe the
          same failure differently. */}
      <p className="mt-2 text-sm text-muted-foreground">{alert.body}</p>

      <p className="mt-2 text-xs text-muted-foreground">
        Found {formatStatementTimestamp(alert.raisedAt)}.
        {alert.acknowledgedAt && (
          <>
            {' '}
            {acknowledgedByName ? `Seen by ${acknowledgedByName}` : 'Seen'}{' '}
            {formatStatementTimestamp(alert.acknowledgedAt)}.
          </>
        )}
        {alert.resolvedAt && <> Fixed by {formatStatementTimestamp(alert.resolvedAt)}.</>}
      </p>

      {alert.status !== 'ACKNOWLEDGED' && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-3"
          onClick={onAcknowledge}
          loading={isAcknowledging}
          loadingLabel="Recording that you have seen it…"
        >
          I have seen this
        </Button>
      )}
    </li>
  );
}

function AlertsSection() {
  const alerts = useAlerts();
  const founders = useFounders();
  const acknowledge = useAcknowledgeAlert();

  // Silence is a reachable state, deliberately. A panel that always has
  // something in it is a panel a founder learns to scroll past, and then
  // the one time it matters they scroll past that too.
  if (!alerts.data || alerts.data.length === 0) return null;

  /** The founder list is a separate, independently-failing read. A name we
   * cannot look up must never stop the acknowledgement itself from being
   * shown — so this returns null and the card says "Seen" without one,
   * rather than the section refusing to render. */
  const nameFor = (founderId: string | null): string | null =>
    founders.data?.find((founder) => founder.id === founderId)?.name ?? null;

  return (
    <section className="space-y-3" aria-labelledby="alerts-heading">
      <h2 id="alerts-heading" className="text-lg font-semibold text-foreground">
        <BellRing className="mr-1.5 inline h-5 w-5 align-[-3px]" aria-hidden="true" />
        What we have told you about
      </h2>
      <p className="text-sm text-muted-foreground">
        Every time these checks were run and something was wrong, it was written down here. Saying
        you have seen one stops it being raised again for the same problem — it does not fix the
        problem, and the check will keep failing until you do.
      </p>
      <ul className="space-y-3">
        {alerts.data.map((alert) => (
          <AlertCard
            key={alert.id}
            alert={alert}
            acknowledgedByName={nameFor(alert.acknowledgedByFounderId)}
            onAcknowledge={() => acknowledge.mutate(alert.id)}
            isAcknowledging={acknowledge.isPending && acknowledge.variables === alert.id}
          />
        ))}
      </ul>
    </section>
  );
}

function VerificationSkeleton() {
  return (
    <div className="space-y-3" role="status" aria-label="Checking your books">
      <Skeleton className="h-20 w-full" />
      {Array.from({ length: 5 }).map((_, i) => (
        <Skeleton key={i} className="h-16 w-full" />
      ))}
    </div>
  );
}

function Finding({ finding }: { finding: VerificationFindingDto }) {
  const Icon = STATUS_ICON[finding.status];
  return (
    <li className="rounded-lg border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-sm font-semibold text-foreground">
          <Icon className="mr-1.5 inline h-4 w-4 align-[-2px]" aria-hidden="true" />
          {finding.title}
        </h3>
        <Badge variant={STATUS_VARIANT[finding.status]}>{STATUS_WORD[finding.status]}</Badge>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">{finding.plainLanguage}</p>
    </li>
  );
}

export function VerificationReportPage() {
  const { data, isLoading, isError, error, isFetching, refetch } = useVerificationReport();

  return (
    <div className="mx-auto max-w-[720px] space-y-6 p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Are my books OK?</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Every consistency check this app knows how to make, run against everything you have
            recorded, right now.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => void refetch()}
          loading={isFetching}
          loadingLabel="Checking…"
        >
          Check again
        </Button>
      </div>

      {/* Outside the report's own boundary, and above it. Above, because a
          founder who arrived here from an alert came to deal with THAT, and
          a screen that made them scroll past a fresh report to find it has
          buried the thing it sent them for. Outside, because the two are
          independent reads — the integrity run walks every invariant in the
          ledger, and an alert somebody needs to acknowledge must not be
          hidden behind it failing or being slow. */}
      <AlertsSection />

      {/* A-07: the verdict is announced when it arrives, not only shown.
          `polite` rather than `assertive` — this is a result the reader
          asked for, not an interruption. */}
      <div aria-live="polite" aria-busy={isFetching} className="space-y-6">
        <QueryBoundary
          isLoading={isLoading}
          isError={isError}
          error={error}
          loadingFallback={<VerificationSkeleton />}
        >
          {data && (
            <>
              <section className="rounded-lg border border-border bg-card p-4">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-lg font-semibold text-foreground">
                    <ShieldCheck
                      className="mr-1.5 inline h-5 w-5 align-[-3px]"
                      aria-hidden="true"
                    />
                    {data.headline}
                  </h2>
                  <Badge variant={STATUS_VARIANT[data.overallStatus]}>
                    {STATUS_WORD[data.overallStatus]}
                  </Badge>
                </div>
                <p className="mt-2 text-sm text-muted-foreground">{data.summary}</p>
                <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
                  <div>
                    <dt className="text-xs text-muted-foreground">Passed</dt>
                    <dd className="tabular-nums text-foreground">{data.passed}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Worth a look</dt>
                    <dd className="tabular-nums text-foreground">{data.warnings}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Needs fixing</dt>
                    <dd className="tabular-nums text-foreground">{data.failed}</dd>
                  </div>
                </dl>
                <p className="mt-4 text-xs text-muted-foreground">
                  Checked {formatStatementTimestamp(data.generatedAt)}.
                </p>
              </section>

              <section className="space-y-3">
                <h2 className="text-lg font-semibold text-foreground">What was checked</h2>
                <ul className="space-y-3">
                  {data.findings.map((finding) => (
                    <Finding key={finding.id} finding={finding} />
                  ))}
                </ul>
              </section>

              {/* AC-078, FR-63. Rendered on every result, pass included. */}
              <section className="rounded-lg border border-border bg-muted/40 p-4">
                <h2 className="text-sm font-semibold text-foreground">
                  <Info className="mr-1.5 inline h-4 w-4 align-[-2px]" aria-hidden="true" />
                  What this cannot tell you
                </h2>
                <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
                  {data.limitations.map((limitation) => (
                    <li key={limitation}>{limitation}</li>
                  ))}
                </ul>
              </section>
            </>
          )}
        </QueryBoundary>
      </div>
    </div>
  );
}
