import { AlertTriangle, CheckCircle2, Info, ShieldCheck } from 'lucide-react';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Badge, type BadgeProps } from '@/components/ui/badge.js';
import { Button } from '@/components/ui/button.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { formatStatementTimestamp } from '@/components/statements/statement-format.js';
import { useVerificationReport } from '@/query/hooks/use-verification.js';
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
