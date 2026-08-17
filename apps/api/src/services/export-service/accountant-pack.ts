import { ValidationError } from '../../errors/AppError.js';
import type { ClientDueService } from '../client-due-service/types.js';
import type { VendorDueService } from '../vendor-due-service/types.js';
import type { LedgerService } from '../report-service/ledger.js';
import type { ReportService } from '../report-service/types.js';
import type { VerificationReportService } from '../verification-report-service/types.js';
import { periodWords } from './csv-table.js';
import {
  adjustingAndClosingEntriesDocument,
  apAgingDocument,
  arAgingDocument,
  balanceSheetDocument,
  generalLedgerDocument,
  incomeStatementDocument,
  manifestDocument,
  retainedEarningsDocument,
  trialBalanceDocument,
  verificationDocument,
} from './pack-members.js';
import type {
  AccountantPack,
  AccountantPackInput,
  AccountantPackManifest,
  PackDocument,
  PackMember,
  PackTieOut,
} from './types.js';

/**
 * FR-203 — the Accountant Pack.
 *
 * > "one download, for any period, assembled in tiers as the engines
 * > behind it land. MVP tier: trial balance (unadjusted and adjusted),
 * > general ledger, Balance Sheet, Income Statement, Statement of Retained
 * > Earnings, AR and AP aging, the adjusting and closing entry listing,
 * > and the verification report. **The pack never claims to contain a
 * > schedule for an engine that does not yet exist.**"
 *
 * ── The clause is the hard part, not the assembly ──────────────────────
 *
 * Assembling ten reports is bookkeeping. The requirement that makes this
 * worth writing carefully is the last sentence, and it cuts two ways:
 *
 *   - The pack must not SHIP a schedule it cannot fill. An empty
 *     depreciation schedule is not a neutral placeholder — to the
 *     accountant opening it, an empty schedule asserts that no asset is
 *     depreciating, which is a claim about the business rather than about
 *     the software.
 *   - The pack must not SILENTLY omit one either. A pack containing eight
 *     documents where ten were expected looks, from the outside, exactly
 *     like a business with nothing to report in the other two.
 *
 * So every member of the tier is NAMED in the manifest with one of three
 * statuses, and the manifest travels as a document (`manifest.csv`), not
 * only as a JSON field — because what reaches the accountant is files.
 *
 * ── Why a failed report does not fail the whole request ────────────────
 *
 * Each member is fetched under `attempt`. A member whose report throws is
 * marked UNAVAILABLE with the failure quoted, and the pack's `complete`
 * flag goes false. Failing the whole download instead would mean one
 * broken report costs the founder the other nine at the moment they most
 * need them; silently dropping it is the exact failure the clause
 * forbids. Saying so is the third option and the right one.
 *
 * UNAVAILABLE and ABSENT are deliberately different statuses. Absent is a
 * decision about this build; unavailable is a fault right now. Collapsing
 * them would let a real outage read as a documented limitation.
 */

const PACK_VERSION = 1;

export interface AccountantPackDeps {
  reports: ReportService;
  ledger: LedgerService;
  clientDue: ClientDueService;
  vendorDue: VendorDueService;
  verification: VerificationReportService;
}

/**
 * The aging reports have no `asOf` parameter — `getClientDueReport()` and
 * `getVendorDueReport()` compute against the current moment (DU-02: every
 * due/aging/overdue figure is computed live, never stored). So a pack for
 * a closed period carries TODAY's aging, and the only honest thing to do
 * is say so on the member rather than let the pack's period heading be
 * read as covering it.
 *
 * This is an API gap, not something to paper over here: an as-at aging
 * belongs in the due-tracking services that own the figure, never in an
 * exporter that would have to re-derive outstanding balances at a date.
 */
const AGING_AS_AT_CAVEAT =
  'Dated at the moment this pack was produced, NOT at the period end. The aging report is a ' +
  'current-moment report — it has no as-at date — so for a period that has already closed, ' +
  "read this as today's aging rather than as the aging on the closing date.";

/** Members of the MVP tier that this build deliberately does not contain,
 * each with the reason. Every one of them is an engine that does not
 * exist, which is precisely the case FR-203's clause is about. */
const ABSENT_MEMBERS: readonly { id: string; title: string; reason: string }[] = [
  {
    id: 'depreciation-schedule',
    title: 'Depreciation Schedule',
    reason:
      'No depreciation engine exists in this build. The Asset Register records acquisition and ' +
      'disposal; the depreciation methods and the schedule they produce are deferred. An empty ' +
      'schedule is not included, because an empty schedule asserts that nothing is ' +
      'depreciating, which is a claim about the business rather than about the software.',
  },
  {
    id: 'inventory-valuation',
    title: 'Inventory Valuation and Movement',
    reason:
      'No inventory engine exists in this build, so nothing can post to a cost-of-sales ' +
      'account and there is no stock to value. This is the same fact the Income Statement ' +
      'states on its own cost-of-goods-sold line rather than reporting a zero it cannot ' +
      'stand behind.',
  },
  {
    id: 'cash-flow-statement',
    title: 'Statement of Cash Flows',
    reason:
      'Not built. Every account already carries the cash-flow classification a statement of ' +
      'cash flows would be built from, but nothing reads that column yet, and a statement ' +
      'assembled from an unread classification would be a guess presented as a statement.',
  },
];

type Attempt<T> = { ok: true; value: T } | { ok: false; reason: string };

async function attempt<T>(load: () => Promise<T>): Promise<Attempt<T>> {
  try {
    return { ok: true, value: await load() };
  } catch (error) {
    return {
      ok: false,
      // The real message, not a generic one. A member missing from an
      // accountant's pack is a thing someone has to act on, and "could not
      // be produced" tells them nothing about what to do next.
      reason: `Could not be produced: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/** Collects documents and their manifest lines together, so a member can
 * never end up in one and not the other — the failure mode the clause is
 * about is exactly a document and its manifest line disagreeing. */
class PackBuilder {
  readonly documents: PackDocument[] = [];
  readonly members: PackMember[] = [];

  /** An INCLUDED member: the document goes in and the manifest line
   * describes the document that actually went in, not what was intended. */
  include(document: PackDocument, caveats: string[] = []): void {
    this.documents.push(document);
    this.members.push({
      id: document.id,
      title: document.title,
      status: 'INCLUDED',
      filename: document.filename,
      rowCount: document.rows.length,
      coverage: document.coverage,
      reason: null,
      caveats,
    });
  }

  unavailable(id: string, title: string, reason: string): void {
    this.members.push({
      id,
      title,
      status: 'UNAVAILABLE',
      filename: null,
      rowCount: null,
      coverage: null,
      reason,
      caveats: [],
    });
  }

  absent(id: string, title: string, reason: string): void {
    this.members.push({
      id,
      title,
      status: 'ABSENT',
      filename: null,
      rowCount: null,
      coverage: null,
      reason,
      caveats: [],
    });
  }

  /** Adds a member from an attempt, in one call, so the INCLUDED and
   * UNAVAILABLE paths cannot drift apart. */
  from<T>(
    id: string,
    title: string,
    result: Attempt<T>,
    build: (value: T) => PackDocument,
    caveats: string[] = [],
  ): void {
    if (result.ok) {
      this.include(build(result.value), caveats);
    } else {
      this.unavailable(id, title, result.reason);
    }
  }
}

export async function buildAccountantPack(
  deps: AccountantPackDeps,
  input: AccountantPackInput,
  generatedAt: Date,
): Promise<AccountantPack> {
  if (input.startDate > input.endDate) {
    throw new ValidationError('The start date comes after the end date. Swap the two.');
  }

  const [unadjusted, adjusted, statements, ledger, arAging, apAging, verification] =
    await Promise.all([
      attempt(() => deps.reports.getTrialBalance({ asOf: input.endDate, scope: 'UNADJUSTED' })),
      attempt(() => deps.reports.getTrialBalance({ asOf: input.endDate, scope: 'ADJUSTED' })),
      // All three primary statements in ONE call, so they are derived from
      // one ledger at one moment and the cross-statement tie-outs the pack
      // reports mean something. Three separate calls would produce three
      // statements from three moments and tie-outs that were true of none
      // of them.
      attempt(() =>
        deps.reports.getFinancialStatements({
          startDate: input.startDate,
          endDate: input.endDate,
        }),
      ),
      attempt(() =>
        deps.ledger.getGeneralLedger({ startDate: input.startDate, endDate: input.endDate }),
      ),
      attempt(() => deps.clientDue.getClientDueReport()),
      attempt(() => deps.vendorDue.getVendorDueReport()),
      attempt(() => deps.verification.run()),
    ]);

  const pack = new PackBuilder();

  pack.from('trial-balance-unadjusted', 'Unadjusted Trial Balance', unadjusted, (report) =>
    trialBalanceDocument(report, 'trial-balance-unadjusted', 'Unadjusted Trial Balance'),
  );
  pack.from('trial-balance-adjusted', 'Adjusted Trial Balance', adjusted, (report) =>
    trialBalanceDocument(report, 'trial-balance-adjusted', 'Adjusted Trial Balance'),
  );

  pack.from('general-ledger', 'General Ledger', ledger, generalLedgerDocument, [
    'Accounts with no opening balance and no posting in this period are not listed. Their ' +
      'absence means they have no history in this period, not that a line was left out.',
  ]);

  pack.from(
    'balance-sheet',
    'Balance Sheet',
    statements,
    (report) => balanceSheetDocument(report.balanceSheet),
    statements.ok && !statements.value.balanceSheet.loans.available
      ? [
          'The current-vs-long-term split of loan principal could not be produced, so the whole ' +
            'loan balance is presented as long-term. That understates current liabilities and ' +
            'flatters the current ratio — the statement says so on its own loan note too.',
        ]
      : [],
  );
  pack.from('income-statement', 'Income Statement', statements, (report) =>
    incomeStatementDocument(report.incomeStatement),
  );
  pack.from('retained-earnings', 'Statement of Retained Earnings', statements, (report) =>
    retainedEarningsDocument(report.statementOfRetainedEarnings),
  );

  pack.from(
    'ar-aging',
    'Money Owed To Us — Aging',
    arAging,
    (report) => arAgingDocument(report, generatedAt),
    [AGING_AS_AT_CAVEAT],
  );
  pack.from(
    'ap-aging',
    'Money We Owe — Aging',
    apAging,
    (report) => apAgingDocument(report, generatedAt),
    [AGING_AS_AT_CAVEAT],
  );

  // Projected from the General Ledger above rather than fetched again, so
  // it cannot disagree with the ledger document sitting beside it in the
  // same pack. If the ledger could not be produced, neither can this.
  pack.from(
    'adjusting-and-closing-entries',
    'Adjusting and Closing Entries',
    ledger,
    adjustingAndClosingEntriesDocument,
    [
      'Listed one LINE per row rather than one entry per row, with no per-entry total. A total ' +
        'per entry would be a figure this export computed, and it computes none — every amount ' +
        'here is the one the ledger already holds.',
    ],
  );

  pack.from('verification-report', 'Verification Report', verification, verificationDocument);

  for (const absent of ABSENT_MEMBERS) {
    pack.absent(absent.id, absent.title, absent.reason);
  }

  const tieOuts: PackTieOut[] = statements.ok
    ? [
        toTieOut('Net income agrees across the statements', statements.value.tieOuts.netIncome),
        toTieOut('Equity movement agrees', statements.value.tieOuts.equityMovement),
        toTieOut('Cash agrees with the money locations', statements.value.tieOuts.cash),
        toTieOut('The Balance Sheet balances', statements.value.tieOuts.balanceSheet),
      ]
    : [];

  const manifest: AccountantPackManifest = {
    packVersion: PACK_VERSION,
    generatedAt,
    periodStart: input.startDate,
    periodEnd: input.endDate,
    basis: 'ACCRUAL',
    basisNote:
      'Accrual basis — revenue is reported when it is earned and expenses when they are ' +
      'incurred, whether or not the money has moved. Every document in this pack is on that ' +
      'basis; none has been filtered down to amounts actually settled in the period.',
    members: pack.members,
    tieOuts,
    complete: pack.members.every((member) => member.status !== 'UNAVAILABLE'),
    completenessStatement: '',
  };
  manifest.completenessStatement = describeCompleteness(manifest);

  // The manifest goes FIRST, so a reader opening the pack meets its
  // account of itself before they meet a figure.
  return { manifest, documents: [manifestDocument(manifest), ...pack.documents] };
}

function toTieOut(label: string, tieOut: { agrees: boolean; verdict: string }): PackTieOut {
  return { label, agrees: tieOut.agrees, verdict: tieOut.verdict };
}

/**
 * The pack's own account of its completeness, in one sentence a reader can
 * act on. The counts are array lengths, not financial figures — this
 * module computes nothing about money, and describing its own contents is
 * the one arithmetic it is allowed.
 */
function describeCompleteness(manifest: AccountantPackManifest): string {
  const included = manifest.members.filter((member) => member.status === 'INCLUDED');
  const absent = manifest.members.filter((member) => member.status === 'ABSENT');
  const unavailable = manifest.members.filter((member) => member.status === 'UNAVAILABLE');
  const period = periodWords(manifest.periodStart, manifest.periodEnd);

  const head =
    `This pack covers ${period} and contains ${included.length} document` +
    `${included.length === 1 ? '' : 's'}.`;

  const absentPart =
    absent.length === 0
      ? ''
      : ` ${absent.length} further document${absent.length === 1 ? ' is' : 's are'} named in ` +
        'this manifest and deliberately NOT included, each with the reason: the engine behind ' +
        'it does not exist in this build, and an empty schedule would assert there is nothing ' +
        'to report rather than that nothing can yet be reported.';

  const unavailablePart =
    unavailable.length === 0
      ? ' Nothing that should be here failed to be produced.'
      : ` ${unavailable.length} document${unavailable.length === 1 ? '' : 's'} that should be ` +
        `here could NOT be produced (${unavailable
          .map((member) => member.title)
          .join(', ')}). That is a fault, not a limitation — treat this pack as incomplete ` +
        'until it is resolved.';

  return `${head}${absentPart}${unavailablePart}`;
}
