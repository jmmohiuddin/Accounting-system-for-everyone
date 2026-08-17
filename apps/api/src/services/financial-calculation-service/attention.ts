import { Prisma } from '@prisma/client';
import type { AttentionItem, AttentionProbe, NeedsAttentionService } from './types.js';
import { fiscalPeriodRepository } from '../../repositories/fiscal-period-repository/fiscal-period.repository.js';
import type { FiscalPeriodRepository } from '../../repositories/fiscal-period-repository/types.js';
import { moneyAccountRepository } from '../../repositories/money-account-repository/money-account.repository.js';
import type { MoneyAccountRepository } from '../../repositories/money-account-repository/types.js';
import { statementImportRepository } from '../../repositories/statement-import-repository/statement-import.repository.js';
import type { StatementImportRepository } from '../../repositories/statement-import-repository/types.js';
import { adjustmentService } from '../adjustment-service/adjustment.service.js';
import type { AdjustmentService } from '../adjustment-service/types.js';
import { clientDueService } from '../client-due-service/client-due.service.js';
import type { ClientDueService } from '../client-due-service/types.js';
import { vendorDueService } from '../vendor-due-service/vendor-due.service.js';
import type { VendorDueService } from '../vendor-due-service/types.js';
import { verificationReportService } from '../verification-report-service/verification-report.service.js';
import type { VerificationReportService } from '../verification-report-service/types.js';

const ZERO = new Prisma.Decimal(0);

/**
 * ══════════════════════════════════════════════════════════════════════
 *  "Needs attention" — the aggregator (FR-176)
 * ══════════════════════════════════════════════════════════════════════
 *
 * Nothing in this product aggregated it before. Every input already
 * existed as a service, and each of those services was reachable from its
 * own screen — which is exactly the problem. A founder only learned that
 * an integrity check had failed by navigating to the integrity screen and
 * asking, and nobody navigates to a screen to ask whether it has bad news.
 *
 * ── Why this is on the server (principle A6) ────────────────────────────
 *
 * The client computes nothing financial. Every count, every total and
 * every verdict below is decided here; the browser receives finished
 * sentences and a route, and renders them. That also means the panel's
 * *priority order* is decided here — ordering is a judgement about which
 * problem matters most, and a judgement made in a component is a judgement
 * that can differ between two screens showing the same list.
 *
 * ── Why every item carries an instruction and a destination ─────────────
 *
 * `whatToDo` and `actionHref` are required fields on `AttentionItem`, not
 * optional decorations. An attention panel that names a problem without a
 * route to fix it is a nag, and the type makes a nag-shaped item
 * impossible to write.
 *
 * ── Why a failed probe becomes an item rather than a shrug ──────────────
 *
 * Each source is read through `probe()`, which converts a thrown error
 * into a visible `COULD_NOT_CHECK` item. If the integrity read is the one
 * that throws — the single most important input here — swallowing it would
 * render an empty, reassuring panel at exactly the moment the books might
 * be broken. "We could not check" and "there is nothing wrong" are
 * different facts and the panel says which one it means.
 *
 * ── Why this is not folded into GET /dashboard ──────────────────────────
 *
 * The integrity read runs every ledger invariant across the whole ledger.
 * The home screen's money figures must not wait on it, so this is its own
 * endpoint that loads and fails independently — the same discipline
 * `dashboard-page.tsx` already applies to its other reads.
 */
export class NeedsAttentionServiceImpl implements NeedsAttentionService {
  constructor(
    private readonly verification: VerificationReportService = verificationReportService,
    private readonly moneyAccounts: MoneyAccountRepository = moneyAccountRepository,
    private readonly statementImports: StatementImportRepository = statementImportRepository,
    private readonly adjustments: AdjustmentService = adjustmentService,
    private readonly fiscalPeriods: FiscalPeriodRepository = fiscalPeriodRepository,
    private readonly clientDue: ClientDueService = clientDueService,
    private readonly vendorDue: VendorDueService = vendorDueService,
  ) {}

  async getNeedsAttention(now: Date = new Date()): Promise<AttentionItem[]> {
    // Every probe runs concurrently and each settles on its own: one slow
    // or broken source must not decide whether the founder is told about
    // the other five.
    const results = await Promise.all([
      this.probeIntegrity(),
      this.probeStatements(),
      this.probeAdjustments(now),
      this.probeOpenPeriod(now),
      this.probeClientOverdue(),
      this.probeVendorOverdue(),
    ]);

    const items = results.flat();

    // CRITICAL first, then declaration order. `sort` on a copy would be
    // gratuitous — `flat()` already returned a fresh array — but the
    // comparator is deliberately stable-by-severity-only so that the
    // declaration order above stays the tiebreak, and re-ordering the
    // probes above is the way to re-order the panel.
    return items.sort((a, b) => severityRank(a.severity) - severityRank(b.severity));
  }

  /**
   * The one that matters most, and the one that reached the user through
   * nothing at all before this existed.
   *
   * Only the engine's *verdict* is used — never its prose. The report's own
   * headline and findings are written for the integrity screen, which is
   * not a Simple-mode surface; lifting them onto the home screen would drag
   * that screen's vocabulary onto this one. The wording here is written for
   * this panel and says the one thing a founder needs at a glance: your
   * books may be wrong, and here is where to find out how.
   */
  private probeIntegrity(): Promise<AttentionItem[]> {
    return probe('integrity', 'check whether your books add up', '/verification', async () => {
      const report = await this.verification.run();

      if (report.failed > 0) {
        return [
          {
            id: 'integrity',
            kind: 'INTEGRITY_CHECK_FAILED',
            severity: 'CRITICAL',
            title: `${count(report.failed, 'safety check', 'safety checks')} on your books failed`,
            whatToDo:
              'Open the checks and read which one failed and what it means. Until it is resolved, treat every figure and every report in this product as unreliable.',
            actionLabel: 'See what failed',
            actionHref: '/verification',
            count: report.failed,
            amount: null,
          },
        ];
      }

      if (report.warnings > 0) {
        return [
          {
            id: 'integrity',
            kind: 'INTEGRITY_CHECK_FAILED',
            severity: 'ACTION',
            title: `${count(report.warnings, 'safety check', 'safety checks')} raised a warning`,
            whatToDo:
              'Read the warnings. Nothing is broken and your figures still hold, but each one describes something that will become a real problem if it is left.',
            actionLabel: 'Read the warnings',
            actionHref: '/verification',
            count: report.warnings,
            amount: null,
          },
        ];
      }

      return [];
    });
  }

  /**
   * Statement imports still IN_PROGRESS, across every money location.
   *
   * There is no "find every unfinished import" repository read, and adding
   * one would change a shared file for a single caller. Money locations are
   * a handful of rows for any business this product serves — a founder has
   * a bank, a wallet and a cash box, not four hundred — so fanning out over
   * them costs one small query each and keeps the repository interface
   * untouched. If a business ever has enough money locations for this to
   * matter, this comment is the place that says what to replace.
   */
  private probeStatements(): Promise<AttentionItem[]> {
    return probe('statements', 'check your bank statements', '/reconciliation', async () => {
      const accounts = await this.moneyAccounts.findMany();
      const perAccount = await Promise.all(
        accounts.map((account) => this.statementImports.findByMoneyAccount(account.id)),
      );
      const unfinished = perAccount.flat().filter((row) => row.status === 'IN_PROGRESS');
      if (unfinished.length === 0) return [];

      return [
        {
          id: 'statements',
          kind: 'STATEMENT_NOT_FINISHED',
          severity: 'ACTION',
          title: `${count(unfinished.length, 'bank statement is', 'bank statements are')} part-way through being matched`,
          whatToDo:
            "Finish matching each one line by line. An unfinished statement is the gap where a payment you never recorded, or one the bank never took, is still hiding — and the balance on screen cannot be checked against the bank's own figure until it is closed.",
          actionLabel: 'Finish matching',
          actionHref: '/reconciliation',
          count: unfinished.length,
          amount: null,
        },
      ];
    });
  }

  /**
   * Month-end adjustments that are due and still waiting.
   *
   * The window opens at the Unix epoch on purpose. `proposeAdjustments`
   * selects schedule rows whose own period has ELAPSED inside the window,
   * so "from the beginning of time until today" is precisely the question
   * this panel asks: what is due now and has not been dealt with. Anchoring
   * the start to the current period instead would hide a row that came due
   * two months ago and was forgotten — which is the only kind this panel
   * exists to catch.
   */
  private probeAdjustments(now: Date): Promise<AttentionItem[]> {
    return probe('adjustments', 'check your month-end adjustments', '/adjustments', async () => {
      const proposals = await this.adjustments.proposeAdjustments(new Date(0), now);
      if (proposals.length === 0) return [];

      const total = proposals.reduce((sum, proposal) => sum.plus(proposal.amount), ZERO);
      return [
        {
          id: 'adjustments',
          kind: 'ADJUSTMENT_WAITING',
          severity: 'ACTION',
          title: `${count(proposals.length, 'month-end adjustment is', 'month-end adjustments are')} waiting for you`,
          whatToDo:
            'Read what each one corrects, then approve it or skip it. Each one moves a cost or a sale into the month it actually belongs to, so until they are dealt with this month’s result is wrong by their total.',
          actionLabel: 'Review adjustments',
          actionHref: '/adjustments',
          count: proposals.length,
          amount: total.toFixed(2),
        },
      ];
    });
  }

  /**
   * A period that is still OPEN after its own end date has passed.
   *
   * Deliberately NOT `closeService.currentPeriod()`: that returns the period
   * containing today, which by definition has not ended yet, so it can never
   * be the period this item is about. The question here is the opposite one
   * — which period should already have been closed and has not been — and
   * only a scan of every period answers it.
   *
   * The OLDEST such period is the one named. A business three months behind
   * has three of these, and being told about all three at once is being told
   * to do three things; being told about the oldest is being told where to
   * start, and the next appears the moment that one is closed.
   */
  private probeOpenPeriod(now: Date): Promise<AttentionItem[]> {
    return probe('period', 'check your months', '/close', async () => {
      const periods = await this.fiscalPeriods.findAll();
      const overdue = periods
        .filter((period) => period.status === 'OPEN' && period.periodEnd.getTime() < now.getTime())
        .sort((a, b) => a.periodEnd.getTime() - b.periodEnd.getTime());

      const oldest = overdue[0];
      if (!oldest) return [];

      return [
        {
          id: 'period',
          kind: 'PERIOD_PAST_ITS_END',
          severity: 'ACTION',
          title: `The period that ended on ${formatDay(oldest.periodEnd)} has not been closed`,
          whatToDo:
            'Work through the closing checklist for it. Closing a period fixes its figures in place, and a period left open keeps changing underneath every statement you have already shown someone.',
          actionLabel: 'Start closing',
          actionHref: '/close',
          count: overdue.length,
          amount: null,
        },
      ];
    });
  }

  private probeClientOverdue(): Promise<AttentionItem[]> {
    return probe('client-overdue', 'check who owes you', '/receivables/aging', async () => {
      const report = await this.clientDue.getClientDueReport();
      if (report.overdueTotal.lessThanOrEqualTo(ZERO)) return [];

      const overdueInvoices = report.clients.reduce(
        (sum, client) => sum + client.invoices.filter((invoice) => invoice.overdue).length,
        0,
      );

      return [
        {
          id: 'client-overdue',
          kind: 'OVERDUE_FROM_CLIENTS',
          severity: 'ACTION',
          title: `${count(overdueInvoices, 'bill you sent is', 'bills you sent are')} past the date they were due`,
          whatToDo:
            'Chase the oldest first — the breakdown puts them at the top. An amount that has sat unpaid the longest is both the least likely to arrive and the one your customer has had the most time to forget.',
          actionLabel: 'See who owes you',
          actionHref: '/receivables/aging',
          count: overdueInvoices,
          amount: report.overdueTotal.toFixed(2),
        },
      ];
    });
  }

  private probeVendorOverdue(): Promise<AttentionItem[]> {
    return probe('vendor-overdue', 'check what you owe', '/payables/aging', async () => {
      const report = await this.vendorDue.getVendorDueReport();
      if (report.overdueTotal.lessThanOrEqualTo(ZERO)) return [];

      const overdueBills = report.vendors.reduce(
        (sum, vendor) => sum + vendor.bills.filter((bill) => bill.overdue).length,
        0,
      );

      return [
        {
          id: 'vendor-overdue',
          kind: 'OVERDUE_TO_VENDORS',
          severity: 'ACTION',
          title: `${count(overdueBills, 'bill you owe is', 'bills you owe are')} past the date it was due`,
          whatToDo:
            'Pay the oldest, or agree a new date with the supplier. Either is fine; the one that costs you a supplier is the overdue bill nobody has mentioned.',
          actionLabel: 'See what you owe',
          actionHref: '/payables/aging',
          count: overdueBills,
          amount: report.overdueTotal.toFixed(2),
        },
      ];
    });
  }
}

function severityRank(severity: AttentionItem['severity']): number {
  return severity === 'CRITICAL' ? 0 : 1;
}

/** `1 bank statement is` / `3 bank statements are` — the noun carries its
 * own verb agreement because English will not let the count decide it. */
function count(n: number, singular: string, plural: string): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

/**
 * `31 July 2026`. Locale and time zone are both pinned: a period end is
 * stored as a bare date at UTC midnight, and letting the server's own zone
 * decide would render the last day of a month as the first of the next one
 * on any host west of Greenwich — on the one field in this item that must
 * never move.
 */
function formatDay(date: Date): string {
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * Runs one source and turns a thrown error into a visible item.
 *
 * `whatItChecks` completes the sentence "We could not …", so it is written
 * as a verb phrase. The destination is the same screen the healthy item
 * would have pointed at: a founder told that something could not be checked
 * still needs somewhere to go.
 */
async function probe(
  id: string,
  whatItChecks: string,
  actionHref: string,
  run: AttentionProbe,
): Promise<AttentionItem[]> {
  try {
    return await run();
  } catch {
    return [
      {
        id: `${id}-unavailable`,
        kind: 'COULD_NOT_CHECK',
        // CRITICAL, not ACTION. A check that did not run has told the
        // founder nothing, and a panel that quietly downgrades its own
        // blind spots is the panel that reassures at the worst moment.
        severity: 'CRITICAL',
        title: `We could not ${whatItChecks} just now`,
        whatToDo:
          'Open the screen below and try again there. Nothing has gone wrong with your records because of this — it means this panel cannot currently tell you whether anything has.',
        actionLabel: 'Open it and retry',
        actionHref,
        count: null,
        amount: null,
      },
    ];
  }
}

export const needsAttentionService = new NeedsAttentionServiceImpl();
