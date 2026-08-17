import type { ClientDueReport } from '../client-due-service/types.js';
import type { VendorDueReport } from '../vendor-due-service/types.js';
import type { GeneralLedgerReport, LedgerEntryLine } from '../report-service/ledger.js';
import type {
  BalanceSheetReport,
  BalanceSheetSection,
  IncomeStatementReport,
  IncomeStatementSection,
  StatementOfRetainedEarningsReport,
  TrialBalanceReport,
} from '../report-service/types.js';
import type { UserVerificationReport } from '../verification-report-service/types.js';
import type { AccountantPackManifest, PackDocument } from './types.js';
import {
  ROW,
  TableBuilder,
  asAtWords,
  boolWord,
  figure,
  isoDate,
  money,
  periodWords,
} from './csv-table.js';

/**
 * One flattener per pack member.
 *
 * Each takes a report object a service produced and projects it into rows.
 * None of them adds, nets, or derives anything: every figure written below
 * is a `Prisma.Decimal` the report already held, and the only
 * transformation applied is `toFixed(2)`.
 *
 * That constraint is what makes the pack trustworthy — an accountant
 * reading the Balance Sheet in this pack and the Balance Sheet on screen is
 * reading the same object twice, not two computations that agree today.
 */

// ── Trial balance (FR-60…FR-63) ────────────────────────────────────────

export function trialBalanceDocument(
  report: TrialBalanceReport,
  id: string,
  title: string,
): PackDocument {
  const table = new TableBuilder([
    'Row',
    'Code',
    'Account',
    'Type',
    'Abnormal',
    'Detail',
    'Debit',
    'Credit',
  ]);

  for (const line of report.lines) {
    table.push([
      ROW.LINE,
      line.accountCode,
      line.accountName,
      line.type,
      boolWord(line.isAbnormal),
      line.abnormalExplanation ?? '',
      money(line.debitBalance),
      money(line.creditBalance),
    ]);
  }

  table.push([
    ROW.TOTAL,
    '',
    'Total',
    '',
    '',
    '',
    money(report.totalDebit),
    money(report.totalCredit),
  ]);

  // FR-60's verdict and FR-63's limitations are the two things a trial
  // balance must SAY, and neither is a figure — so both travel as notes
  // rather than being dropped on the way into a file. A pack whose trial
  // balance carried its totals but not "what this cannot catch" would ship
  // the reassurance and leave out the warning.
  table.push([ROW.NOTE, '', 'Does it balance?', '', '', report.verdict, '', '']);
  table.push([
    ROW.NOTE,
    '',
    'What this report cannot catch',
    '',
    '',
    report.limitations.summary,
    '',
    '',
  ]);
  for (const limitation of report.limitations.cannotCatch) {
    table.push([ROW.NOTE, '', limitation.mistake, '', '', limitation.whyItStillBalances, '', '']);
  }
  table.push([
    ROW.NOTE,
    '',
    'What does catch them',
    '',
    '',
    report.limitations.whatCatchesThem,
    '',
    '',
  ]);

  return {
    id,
    title,
    filename: `${id}.csv`,
    coverage: asAtWords(report.asOf),
    headers: table.headers,
    rows: table.rows,
  };
}

// ── General ledger (FR-52) ─────────────────────────────────────────────

const LEDGER_HEADERS = [
  'Row',
  'Code',
  'Account',
  'Date',
  'Reference',
  'Other side of the entry',
  'Debit',
  'Credit',
  'Balance',
];

/** The counter-account cell, spelled out. A file has room a table column
 * does not, so a split names every account rather than only counting them
 * — the same choice the on-screen ledger export makes. */
function counterAccountCell(line: LedgerEntryLine): string {
  if (line.counterAccounts.length === 0) return line.counterAccountSummary;
  const names = line.counterAccounts.map(
    (counter) => `${counter.accountCode} ${counter.accountName}`,
  );
  return line.isSplit ? `${line.counterAccountSummary}: ${names.join('; ')}` : names[0]!;
}

export function generalLedgerDocument(report: GeneralLedgerReport): PackDocument {
  const table = new TableBuilder(LEDGER_HEADERS);

  for (const account of report.accounts) {
    table.push([
      ROW.OPENING,
      account.accountCode,
      account.accountName,
      '',
      '',
      'Balance brought forward',
      '',
      '',
      money(account.openingBalance),
    ]);

    for (const line of account.lines) {
      table.push([
        ROW.ENTRY,
        account.accountCode,
        account.accountName,
        isoDate(line.entryDate),
        line.referenceNumber,
        counterAccountCell(line),
        money(line.debit),
        money(line.credit),
        money(line.runningBalance),
      ]);
    }

    // Two rows, not one: a column total and a balance are different kinds
    // of number, and putting them on one line invites a reader to treat
    // the balance as the sum of the two columns beside it.
    table.push([
      ROW.TOTAL,
      account.accountCode,
      account.accountName,
      '',
      '',
      'Movements in this period',
      money(account.totalDebits),
      money(account.totalCredits),
      '',
    ]);
    table.push([
      ROW.CLOSING,
      account.accountCode,
      account.accountName,
      '',
      '',
      'Balance carried forward',
      '',
      '',
      money(account.closingBalance),
    ]);
  }

  table.push([
    ROW.NOTE,
    '',
    'Does the period cross-foot?',
    '',
    '',
    report.crossFootVerdict,
    money(report.totalDebits),
    money(report.totalCredits),
    '',
  ]);

  return {
    id: 'general-ledger',
    title: 'General Ledger',
    filename: 'general-ledger.csv',
    coverage: periodWords(report.periodStart, report.periodEnd),
    headers: table.headers,
    rows: table.rows,
  };
}

// ── The adjusting and closing entry listing ────────────────────────────

/**
 * Projected from the General Ledger this pack already holds, not from a
 * second query.
 *
 * Every adjusting and closing entry in the period is already in the
 * ledger, flagged, with its counter-accounts resolved — so selecting the
 * flagged lines is a projection of an object the pack already has, and it
 * cannot disagree with the ledger document beside it. Fetching the same
 * entries again through a different path could.
 *
 * LINES are listed, not entries with a total per entry. A per-entry total
 * would be arithmetic, and this module does none: an accountant reading
 * this listing wants to see which accounts an adjustment touched, which is
 * what the lines say.
 */
export function adjustingAndClosingEntriesDocument(ledger: GeneralLedgerReport): PackDocument {
  const table = new TableBuilder([
    'Row',
    'Kind',
    'Date',
    'Reference',
    'Code',
    'Account',
    'Other side of the entry',
    'Debit',
    'Credit',
    'Reason',
  ]);

  const flagged = ledger.accounts
    .flatMap((account) =>
      account.lines
        .filter((line) => line.isAdjusting || line.isClosing)
        .map((line) => ({ account, line })),
    )
    .sort((a, b) => {
      const byDate = a.line.entryDate.getTime() - b.line.entryDate.getTime();
      if (byDate !== 0) return byDate;
      const byReference = a.line.referenceNumber.localeCompare(b.line.referenceNumber);
      if (byReference !== 0) return byReference;
      return a.account.accountCode.localeCompare(b.account.accountCode);
    });

  for (const { account, line } of flagged) {
    table.push([
      ROW.ENTRY,
      // An entry can be both — the reversal of a closing entry inherits
      // both flags — so this reports what is set rather than picking one.
      [line.isAdjusting ? 'Adjusting' : null, line.isClosing ? 'Closing' : null]
        .filter(Boolean)
        .join(' and '),
      isoDate(line.entryDate),
      line.referenceNumber,
      account.accountCode,
      account.accountName,
      counterAccountCell(line),
      money(line.debit),
      money(line.credit),
      line.reason ?? '',
    ]);
  }

  if (flagged.length === 0) {
    // An empty listing and a missing listing look identical in a file, and
    // they mean opposite things — one says nothing was adjusted, the other
    // says nobody looked.
    table.push([
      ROW.NOTE,
      '',
      '',
      '',
      '',
      'No adjusting or closing entries',
      'Nothing in this period was flagged as an adjusting or a closing entry. That is a ' +
        'statement about the period, not a gap in this pack.',
      '',
      '',
      '',
    ]);
  }

  return {
    id: 'adjusting-and-closing-entries',
    title: 'Adjusting and Closing Entries',
    filename: 'adjusting-and-closing-entries.csv',
    coverage: periodWords(ledger.periodStart, ledger.periodEnd),
    headers: table.headers,
    rows: table.rows,
  };
}

// ── Balance Sheet (FR-150, FR-151) ─────────────────────────────────────

function balanceSheetSection(table: TableBuilder, section: BalanceSheetSection): void {
  for (const line of section.lines) {
    table.push([
      ROW.LINE,
      section.title,
      line.accountCode ?? '',
      line.accountName,
      line.placement,
      figure(line.figure),
    ]);
    // Contra lines are written under the account they reduce, as their own
    // row kind. Netting them away would hide what was netted, which is the
    // one thing AC-030 asks a Balance Sheet to show.
    for (const contra of line.contraLines) {
      table.push([
        ROW.CONTRA,
        section.title,
        contra.accountCode,
        `${contra.accountName} (netted against ${line.accountName})`,
        'CONTRA',
        figure(contra.figure),
      ]);
    }
  }
  table.push([
    ROW.SUBTOTAL,
    section.title,
    '',
    `Total — ${section.title}`,
    '',
    figure(section.total),
  ]);
}

export function balanceSheetDocument(report: BalanceSheetReport): PackDocument {
  const table = new TableBuilder(['Row', 'Section', 'Code', 'Account', 'Placement', 'Amount']);

  balanceSheetSection(table, report.currentAssets);
  balanceSheetSection(table, report.nonCurrentAssets);
  table.push([ROW.TOTAL, 'Assets', '', 'Total Assets', '', figure(report.totalAssets)]);

  balanceSheetSection(table, report.currentLiabilities);
  balanceSheetSection(table, report.longTermLiabilities);
  table.push([
    ROW.TOTAL,
    'Liabilities',
    '',
    'Total Liabilities',
    '',
    figure(report.totalLiabilities),
  ]);

  balanceSheetSection(table, report.equity);
  table.push([
    ROW.SUBTOTAL,
    report.equity.title,
    '',
    'Undistributed earnings (the retained-earnings block)',
    'DERIVED',
    figure(report.retainedEarningsBlock),
  ]);
  table.push([ROW.TOTAL, 'Equity', '', "Total Owner's Equity", '', figure(report.totalEquity)]);
  table.push([
    ROW.TOTAL,
    '',
    '',
    "Total Liabilities and Owner's Equity",
    '',
    figure(report.totalLiabilitiesAndEquity),
  ]);

  // The three sentences this statement asserts about itself (§16.6). A
  // Balance Sheet exported without them is a table of numbers that happens
  // to balance rather than one that says it does.
  table.push([ROW.NOTE, '', '', report.equation.label, '', report.equation.verdict]);
  table.push([ROW.NOTE, '', '', report.cashTieOut.label, '', report.cashTieOut.verdict]);
  table.push([ROW.NOTE, '', '', 'Loans — current vs long-term', '', report.loans.note]);

  return {
    id: 'balance-sheet',
    title: 'Balance Sheet',
    filename: 'balance-sheet.csv',
    coverage: asAtWords(report.header.asOf ?? report.header.generatedAt),
    headers: table.headers,
    rows: table.rows,
  };
}

// ── Income Statement (FR-152) ──────────────────────────────────────────

function incomeStatementSection(table: TableBuilder, section: IncomeStatementSection): void {
  for (const line of section.lines) {
    table.push([ROW.LINE, section.title, line.accountCode, line.accountName, figure(line.figure)]);
  }
  table.push([ROW.SUBTOTAL, section.title, '', `Total — ${section.title}`, figure(section.total)]);
}

export function incomeStatementDocument(report: IncomeStatementReport): PackDocument {
  const table = new TableBuilder(['Row', 'Section', 'Code', 'Account', 'Amount']);

  incomeStatementSection(table, report.revenue);
  table.push([ROW.LINE, 'Deductions', '', 'Sales returns', figure(report.salesReturns)]);
  table.push([ROW.LINE, 'Deductions', '', 'Sales discounts', figure(report.salesDiscounts)]);
  table.push([ROW.SUBTOTAL, 'Deductions', '', 'Net Sales', figure(report.netSales)]);

  incomeStatementSection(table, report.costOfGoodsSold);
  table.push([ROW.SUBTOTAL, 'Gross Profit', '', 'Gross Profit', figure(report.grossProfit)]);

  incomeStatementSection(table, report.operatingExpenses);
  table.push([
    ROW.SUBTOTAL,
    'Operating Income',
    '',
    'Operating Income',
    figure(report.operatingIncome),
  ]);

  incomeStatementSection(table, report.otherIncome);
  incomeStatementSection(table, report.otherExpenses);
  table.push([
    ROW.SUBTOTAL,
    'Income Before Tax',
    '',
    'Income Before Tax',
    figure(report.incomeBeforeTax),
  ]);
  table.push([ROW.LINE, 'Income Tax', '', 'Income Tax Expense', figure(report.incomeTaxExpense)]);
  table.push([ROW.TOTAL, '', '', 'Net Income', figure(report.netIncome)]);

  // FR-164: a margin that could not be computed is reported as such, never
  // as zero. Zero margin and undefined margin are different facts, and on
  // a period with no sales the second is the true one.
  table.push([
    ROW.NOTE,
    '',
    '',
    'Gross profit margin',
    report.grossProfitMargin === null
      ? 'not meaningful — there were no net sales to take a margin on'
      : `${report.grossProfitMargin.toFixed(1)}%`,
  ]);
  table.push([ROW.NOTE, '', '', 'Net sales', report.netSalesNote]);
  table.push([ROW.NOTE, '', '', 'Cost of goods sold', report.cogsNote]);
  table.push([ROW.NOTE, '', '', 'Income tax expense', report.incomeTaxNote]);

  return {
    id: 'income-statement',
    title: 'Income Statement',
    filename: 'income-statement.csv',
    coverage: periodWords(
      report.header.periodStart ?? report.header.generatedAt,
      report.header.periodEnd ?? report.header.generatedAt,
    ),
    headers: table.headers,
    rows: table.rows,
  };
}

// ── Statement of Retained Earnings (FR-153) ────────────────────────────

export function retainedEarningsDocument(report: StatementOfRetainedEarningsReport): PackDocument {
  const table = new TableBuilder(['Row', 'Owner', 'Movement', 'Amount']);

  table.push([
    ROW.LINE,
    '',
    'Beginning retained earnings',
    figure(report.beginningRetainedEarnings),
  ]);
  table.push([ROW.LINE, '', 'Net income for the period', figure(report.netIncome)]);
  table.push([ROW.LINE, '', "Owner's distributions", figure(report.distributions)]);
  table.push([ROW.LINE, '', 'Other movements', figure(report.otherMovements)]);
  table.push([ROW.TOTAL, '', 'Ending retained earnings', figure(report.endingRetainedEarnings)]);

  for (const owner of report.owners) {
    table.push([ROW.LINE, owner.founderName, 'Beginning balance', figure(owner.beginningBalance)]);
    table.push([
      ROW.LINE,
      owner.founderName,
      'Earnings allocated',
      figure(owner.earningsAllocated),
    ]);
    table.push([ROW.LINE, owner.founderName, 'Distributions', figure(owner.distributions)]);
    table.push([ROW.LINE, owner.founderName, 'Other movements', figure(owner.otherMovements)]);
    table.push([ROW.SUBTOTAL, owner.founderName, 'Ending balance', figure(owner.endingBalance)]);
  }

  table.push([ROW.NOTE, '', 'How this was worked out', report.formula]);
  table.push([
    ROW.NOTE,
    '',
    'Does the roll-forward tie out?',
    report.rollForwardTiesOut
      ? 'Yes — beginning plus net income less distributions explains the whole movement, with ' +
        'nothing left over.'
      : 'No — something moved retained earnings that the roll-forward does not name. It is ' +
        'reported above as "Other movements" rather than folded into one of the named lines.',
  ]);
  table.push([ROW.NOTE, '', 'The bridge between the statements', report.bridge.explanation]);
  for (const note of report.notes) {
    table.push([ROW.NOTE, '', 'Note', note]);
  }

  return {
    id: 'retained-earnings',
    title: 'Statement of Retained Earnings',
    filename: 'retained-earnings.csv',
    coverage: periodWords(
      report.header.periodStart ?? report.header.generatedAt,
      report.header.periodEnd ?? report.header.generatedAt,
    ),
    headers: table.headers,
    rows: table.rows,
  };
}

// ── AR and AP aging ────────────────────────────────────────────────────

const AGING_HEADERS = [
  'Row',
  'Party',
  'Item',
  'Due date',
  'Status',
  'Overdue',
  'Total',
  'Settled',
  'Outstanding',
];

/**
 * The as-at date is passed in rather than read off the report, which
 * carries none. It is the date the caller ASKED `getClientDueReport(asOf)`
 * for, so it is the date these figures stand at — heading the document
 * with anything else, the moment the pack was produced for instance, would
 * date it to a day its own figures do not belong to.
 */
export function arAgingDocument(report: ClientDueReport, asOf: Date): PackDocument {
  const table = new TableBuilder(AGING_HEADERS);

  for (const bucket of report.aging) {
    table.push([ROW.BUCKET, '', bucket.label, '', '', '', '', '', money(bucket.amount)]);
  }

  for (const client of report.clients) {
    table.push([
      ROW.SUBTOTAL,
      client.client.name,
      'All invoices',
      '',
      '',
      '',
      '',
      '',
      money(client.totalDue),
    ]);
    for (const invoice of client.invoices) {
      table.push([
        ROW.LINE,
        client.client.name,
        invoice.invoice.invoiceNumber,
        isoDate(invoice.invoice.dueDate),
        invoice.status,
        boolWord(invoice.overdue),
        money(invoice.totalAmount),
        money(invoice.totalReceived),
        money(invoice.outstandingAmount),
      ]);
    }
  }

  table.push([
    ROW.TOTAL,
    '',
    'Owed to the business',
    '',
    '',
    '',
    '',
    '',
    money(report.companyTotalDue),
  ]);
  table.push([ROW.TOTAL, '', 'Of which overdue', '', '', '', '', '', money(report.overdueTotal)]);

  return {
    id: 'ar-aging',
    title: 'Money Owed To Us — Aging',
    filename: 'ar-aging.csv',
    coverage: asAtWords(asOf),
    headers: table.headers,
    rows: table.rows,
  };
}

/** As `arAgingDocument` above: the date is the one the report was asked
 * for, not the moment the pack was assembled. */
export function apAgingDocument(report: VendorDueReport, asOf: Date): PackDocument {
  const table = new TableBuilder(AGING_HEADERS);

  for (const bucket of report.aging) {
    table.push([ROW.BUCKET, '', bucket.label, '', '', '', '', '', money(bucket.amount)]);
  }

  for (const vendor of report.vendors) {
    table.push([
      ROW.SUBTOTAL,
      vendor.vendor.name,
      'All bills',
      '',
      '',
      '',
      '',
      '',
      money(vendor.totalDue),
    ]);
    for (const bill of vendor.bills) {
      table.push([
        ROW.LINE,
        vendor.vendor.name,
        bill.bill.billNumber,
        isoDate(bill.bill.dueDate),
        bill.status,
        boolWord(bill.overdue),
        money(bill.totalAmount),
        money(bill.totalPaid),
        money(bill.outstandingAmount),
      ]);
    }
  }

  table.push([
    ROW.TOTAL,
    '',
    'Owed by the business',
    '',
    '',
    '',
    '',
    '',
    money(report.companyTotalDue),
  ]);
  table.push([ROW.TOTAL, '', 'Of which overdue', '', '', '', '', '', money(report.overdueTotal)]);

  return {
    id: 'ap-aging',
    title: 'Money We Owe — Aging',
    filename: 'ap-aging.csv',
    coverage: asAtWords(asOf),
    headers: table.headers,
    rows: table.rows,
  };
}

// ── Verification report (FR-193) ───────────────────────────────────────

export function verificationDocument(report: UserVerificationReport): PackDocument {
  const table = new TableBuilder(['Row', 'Check', 'Status', 'What it means']);

  table.push([ROW.NOTE, 'Overall', report.overallStatus, report.headline]);
  table.push([ROW.NOTE, 'Overall', report.overallStatus, report.summary]);
  table.push([
    ROW.NOTE,
    'Counts',
    '',
    `${report.passed} passed, ${report.failed} failed, ${report.warnings} warnings.`,
  ]);

  for (const finding of report.findings) {
    table.push([ROW.FINDING, finding.title, finding.status, finding.plainLanguage]);
  }

  // The limitations are part of the report, not decoration. An integrity
  // report that overstates its own reach is worse than none, because it is
  // believed — and an export is exactly where the caveats get dropped.
  for (const limitation of report.limitations) {
    table.push([ROW.NOTE, 'What this cannot tell you', '', limitation]);
  }

  return {
    id: 'verification-report',
    title: 'Verification Report',
    filename: 'verification-report.csv',
    coverage: `as at ${report.generatedAt.slice(0, 10)}`,
    headers: table.headers,
    rows: table.rows,
  };
}

// ── The manifest, as a document ────────────────────────────────────────

/**
 * The manifest is the FIRST document in the pack, and it is a document
 * rather than only a JSON field for one reason: a founder who exports this
 * and mails the files to their accountant sends files, not a JSON
 * response. If the account the pack gives of itself lived only in the API
 * envelope, the thing that actually reaches the accountant would be a pile
 * of CSVs with no statement of what is missing from it — which is the
 * failure FR-203's clause exists to prevent.
 */
export function manifestDocument(manifest: AccountantPackManifest): PackDocument {
  const table = new TableBuilder(['Row', 'Item', 'Status', 'Coverage', 'File', 'Rows', 'Detail']);

  table.push([
    ROW.NOTE,
    'Period',
    '',
    periodWords(manifest.periodStart, manifest.periodEnd),
    '',
    '',
    '',
  ]);
  table.push([ROW.NOTE, 'Basis', manifest.basis, '', '', '', manifest.basisNote]);
  table.push([
    ROW.NOTE,
    'Produced',
    '',
    manifest.generatedAt.toISOString(),
    '',
    '',
    'A pack is a pure function of the books at the moment it was produced. Two packs for the ' +
      'same period differ only by what was recorded in between.',
  ]);
  table.push([
    ROW.NOTE,
    'Completeness',
    manifest.complete ? 'COMPLETE' : 'INCOMPLETE',
    '',
    '',
    '',
    manifest.completenessStatement,
  ]);

  for (const member of manifest.members) {
    table.push([
      ROW.ITEM,
      member.title,
      member.status,
      member.coverage ?? '',
      member.filename ?? '',
      member.rowCount === null ? '' : String(member.rowCount),
      member.reason ?? '',
    ]);
    for (const caveat of member.caveats) {
      table.push([ROW.NOTE, member.title, 'CAVEAT', '', '', '', caveat]);
    }
  }

  for (const tieOut of manifest.tieOuts) {
    table.push([
      ROW.NOTE,
      tieOut.label,
      tieOut.agrees ? 'AGREES' : 'DOES NOT AGREE',
      '',
      '',
      '',
      tieOut.verdict,
    ]);
  }

  return {
    id: 'manifest',
    title: 'What is in this pack',
    filename: 'manifest.csv',
    coverage: periodWords(manifest.periodStart, manifest.periodEnd),
    headers: table.headers,
    rows: table.rows,
  };
}
