import { Prisma } from '@prisma/client';
import type {
  BalanceSheetContraLineDto,
  BalanceSheetDto,
  BalanceSheetLineDto,
  BalanceSheetSectionDto,
  BasisAdjustmentSummaryDto,
  BasisComparisonDto,
  BasisComparisonLineDto,
  CashBasisExplanationDto,
  CashFlowLineDto,
  CashFlowPresentationComparisonDto,
  CashFlowSectionDto,
  CashFlowStatementDto,
  DirectCashFlowDto,
  IndirectCashFlowDto,
  FinancialStatementsDto,
  FounderEquityStatementDto,
  FounderEquityStatementLineDto,
  IncomeStatementDto,
  IncomeStatementLineDto,
  IncomeStatementSectionDto,
  LoanClassificationDto,
  OwnerRetainedEarningsLineDto,
  PresentedMoneyDto,
  ProfitAndLossDto,
  ProfitAndLossLineDto,
  StatementFigureDto,
  StatementHeaderDto,
  StatementOfRetainedEarningsDto,
  StatementTieOutDto,
  StatementTieOutsDto,
  TrialBalanceDto,
  TrialBalanceLineDto,
  VatSummaryDto,
} from '@nfos/shared';
import type {
  BalanceSheetContraLine,
  BalanceSheetLine,
  BalanceSheetReport,
  BalanceSheetSection,
  BasisAdjustmentSummary,
  BasisComparisonLine,
  BasisComparisonReport,
  CashBasisExplanation,
  FinancialStatementsReport,
  FounderEquityStatement,
  FounderEquityStatementLine,
  IncomeStatementLine,
  IncomeStatementReport,
  IncomeStatementSection,
  LoanClassification,
  OwnerRetainedEarningsLine,
  ProfitAndLossLine,
  ProfitAndLossReport,
  StatementFigure,
  StatementHeader,
  StatementOfRetainedEarningsReport,
  StatementTieOut,
  StatementTieOuts,
  TrialBalanceLine,
  TrialBalanceReport,
  VatSummaryReport,
} from '../services/report-service/types.js';
import type {
  CashFlowLine,
  CashFlowPresentationComparison,
  CashFlowSection,
  CashFlowStatementReport,
  DirectCashFlow,
  IndirectCashFlow,
} from '../services/report-service/cash-flow/types.js';
import { toIsoString, toMoneyString } from './common.js';

export type {
  BalanceSheetDto,
  CashFlowStatementDto,
  FinancialStatementsDto,
  FounderEquityStatementDto,
  FounderEquityStatementLineDto,
  IncomeStatementDto,
  ProfitAndLossDto,
  ProfitAndLossLineDto,
  StatementOfRetainedEarningsDto,
  TrialBalanceDto,
  TrialBalanceLineDto,
  VatSummaryDto,
};

/**
 * RS-11 / GAC-11: negative figures render in parentheses on every financial
 * statement — the convention the source uses throughout, and the one an
 * accountant reads without thinking about it.
 *
 * Done HERE, in the backend, and shipped as text alongside the plain signed
 * value. Rule A6 is that the client computes nothing: a minus sign turned
 * into brackets in a React component is a formatting rule living in two
 * places, and the day one of them changes the statements start disagreeing
 * with each other about what a number looks like. The machine-readable
 * `value` is still a plain signed 2-decimal string, so nothing downstream
 * has to parse brackets to get the number back.
 */
export function toStatementDisplay(value: Prisma.Decimal | null | undefined): string {
  const amount = value ?? new Prisma.Decimal(0);
  const magnitude = amount.abs().toFixed(2);
  // `isZero` guards the one confusing case: a value that rounds to zero but
  // is technically negative would otherwise print as "(0.00)".
  return amount.isNegative() && !amount.isZero() ? `(${magnitude})` : magnitude;
}

function toPresentedMoneyDto(value: Prisma.Decimal): PresentedMoneyDto {
  return { value: toMoneyString(value), display: toStatementDisplay(value) };
}

function toStatementFigureDto(figure: StatementFigure): StatementFigureDto {
  return {
    value: toMoneyString(figure.amount),
    display: toStatementDisplay(figure.amount),
    comparativeValue:
      figure.comparativeAmount === null ? null : toMoneyString(figure.comparativeAmount),
    comparativeDisplay:
      figure.comparativeAmount === null ? null : toStatementDisplay(figure.comparativeAmount),
    variance: figure.variance === null ? null : toMoneyString(figure.variance),
    varianceDisplay: figure.variance === null ? null : toStatementDisplay(figure.variance),
  };
}

function toStatementHeaderDto(header: StatementHeader): StatementHeaderDto {
  return {
    statement: header.statement,
    title: header.title,
    basis: header.basis,
    basisNote: header.basisNote,
    asOf: header.asOf === null ? null : toIsoString(header.asOf),
    comparativeAsOf: header.comparativeAsOf === null ? null : toIsoString(header.comparativeAsOf),
    periodStart: header.periodStart === null ? null : toIsoString(header.periodStart),
    periodEnd: header.periodEnd === null ? null : toIsoString(header.periodEnd),
    comparativePeriodStart:
      header.comparativePeriodStart === null ? null : toIsoString(header.comparativePeriodStart),
    comparativePeriodEnd:
      header.comparativePeriodEnd === null ? null : toIsoString(header.comparativePeriodEnd),
    generatedAt: toIsoString(header.generatedAt),
  };
}

function toStatementTieOutDto(tie: StatementTieOut): StatementTieOutDto {
  return {
    label: tie.label,
    left: toPresentedMoneyDto(tie.left),
    leftLabel: tie.leftLabel,
    right: toPresentedMoneyDto(tie.right),
    rightLabel: tie.rightLabel,
    difference: toPresentedMoneyDto(tie.difference),
    agrees: tie.agrees,
    verdict: tie.verdict,
  };
}

function toTrialBalanceLineDto(line: TrialBalanceLine): TrialBalanceLineDto {
  return {
    accountId: line.accountId,
    accountCode: line.accountCode,
    accountName: line.accountName,
    type: line.type,
    debitBalance: toMoneyString(line.debitBalance),
    creditBalance: toMoneyString(line.creditBalance),
    isAbnormal: line.isAbnormal,
    abnormalExplanation: line.abnormalExplanation,
  };
}

export function toTrialBalanceDto(report: TrialBalanceReport): TrialBalanceDto {
  return {
    header: toStatementHeaderDto(report.header),
    asOf: toIsoString(report.asOf),
    scope: report.scope,
    lines: report.lines.map(toTrialBalanceLineDto),
    totalDebit: toMoneyString(report.totalDebit),
    totalCredit: toMoneyString(report.totalCredit),
    balanced: report.balanced,
    verdict: report.verdict,
    limitations: {
      summary: report.limitations.summary,
      cannotCatch: report.limitations.cannotCatch.map((item) => ({
        mistake: item.mistake,
        whyItStillBalances: item.whyItStillBalances,
      })),
      whatCatchesThem: report.limitations.whatCatchesThem,
    },
  };
}

function toBalanceSheetContraLineDto(line: BalanceSheetContraLine): BalanceSheetContraLineDto {
  return {
    accountId: line.accountId,
    accountCode: line.accountCode,
    accountName: line.accountName,
    figure: toStatementFigureDto(line.figure),
  };
}

function toBalanceSheetLineDto(line: BalanceSheetLine): BalanceSheetLineDto {
  return {
    accountId: line.accountId,
    accountCode: line.accountCode,
    accountName: line.accountName,
    figure: toStatementFigureDto(line.figure),
    grossFigure: toStatementFigureDto(line.grossFigure),
    contraLines: line.contraLines.map(toBalanceSheetContraLineDto),
    placement: line.placement,
    // FR-11. Carried beside `figure`, never folded into it — see
    // `report-service/account-rollup.ts` on why that distinction is the
    // whole safety property of the feature.
    depth: line.depth,
    rolledUpFigure: toStatementFigureDto(line.rolledUpFigure),
  };
}

function toBalanceSheetSectionDto(section: BalanceSheetSection): BalanceSheetSectionDto {
  return {
    title: section.title,
    lines: section.lines.map(toBalanceSheetLineDto),
    total: toStatementFigureDto(section.total),
  };
}

function toLoanClassificationDto(loans: LoanClassification): LoanClassificationDto {
  return {
    available: loans.available,
    currentPortion: toStatementFigureDto(loans.currentPortion),
    longTermPortion: toStatementFigureDto(loans.longTermPortion),
    total: toStatementFigureDto(loans.total),
    note: loans.note,
  };
}

export function toBalanceSheetDto(report: BalanceSheetReport): BalanceSheetDto {
  return {
    header: toStatementHeaderDto(report.header),
    currentAssets: toBalanceSheetSectionDto(report.currentAssets),
    nonCurrentAssets: toBalanceSheetSectionDto(report.nonCurrentAssets),
    totalAssets: toStatementFigureDto(report.totalAssets),
    currentLiabilities: toBalanceSheetSectionDto(report.currentLiabilities),
    longTermLiabilities: toBalanceSheetSectionDto(report.longTermLiabilities),
    totalLiabilities: toStatementFigureDto(report.totalLiabilities),
    loans: toLoanClassificationDto(report.loans),
    equity: toBalanceSheetSectionDto(report.equity),
    retainedEarningsBlock: toStatementFigureDto(report.retainedEarningsBlock),
    totalEquity: toStatementFigureDto(report.totalEquity),
    totalLiabilitiesAndEquity: toStatementFigureDto(report.totalLiabilitiesAndEquity),
    equation: toStatementTieOutDto(report.equation),
    cashTieOut: toStatementTieOutDto(report.cashTieOut),
  };
}

function toIncomeStatementLineDto(line: IncomeStatementLine): IncomeStatementLineDto {
  return {
    accountId: line.accountId,
    accountCode: line.accountCode,
    accountName: line.accountName,
    figure: toStatementFigureDto(line.figure),
    // FR-11 — see `toBalanceSheetLineDto` above.
    depth: line.depth,
    rolledUpFigure: toStatementFigureDto(line.rolledUpFigure),
  };
}

function toIncomeStatementSectionDto(section: IncomeStatementSection): IncomeStatementSectionDto {
  return {
    title: section.title,
    lines: section.lines.map(toIncomeStatementLineDto),
    total: toStatementFigureDto(section.total),
  };
}

function toBasisAdjustmentSummaryDto(
  adjustments: BasisAdjustmentSummary,
): BasisAdjustmentSummaryDto {
  return {
    revenueRemoved: adjustments.revenueRemoved.toFixed(2),
    revenueAddedBack: adjustments.revenueAddedBack.toFixed(2),
    expenseRemoved: adjustments.expenseRemoved.toFixed(2),
    expenseAddedBack: adjustments.expenseAddedBack.toFixed(2),
    nonCashExpenseExcluded: adjustments.nonCashExpenseExcluded.toFixed(2),
    notYetReTimed: adjustments.notYetReTimed.toFixed(2),
    unattributed: adjustments.unattributed.toFixed(2),
  };
}

function toCashBasisExplanationDto(
  explanation: CashBasisExplanation | null,
): CashBasisExplanationDto | null {
  // Null survives as null. Mapping it to a zeroed summary here would undo the
  // one distinction this field exists to make: "no filter was applied" is not
  // "the filter changed nothing".
  if (explanation === null) return null;
  return {
    adjustments: toBasisAdjustmentSummaryDto(explanation.adjustments),
    notes: [...explanation.notes],
  };
}

function toBasisComparisonLineDto(line: BasisComparisonLine): BasisComparisonLineDto {
  return {
    label: line.label,
    accrual: line.accrual.toFixed(2),
    cash: line.cash.toFixed(2),
    difference: line.difference.toFixed(2),
    explanation: line.explanation,
  };
}

export function toBasisComparisonDto(report: BasisComparisonReport): BasisComparisonDto {
  return {
    header: toStatementHeaderDto(report.header),
    periodStart: report.periodStart.toISOString(),
    periodEnd: report.periodEnd.toISOString(),
    accrualStatement: toIncomeStatementDto(report.accrualStatement),
    cashStatement: toIncomeStatementDto(report.cashStatement),
    lines: report.lines.map(toBasisComparisonLineDto),
    netIncomeDifference: report.netIncomeDifference.toFixed(2),
    reconciliation: report.reconciliation.map(toBasisComparisonLineDto),
    adjustments: toBasisAdjustmentSummaryDto(report.adjustments),
    notes: [...report.notes],
  };
}

export function toIncomeStatementDto(report: IncomeStatementReport): IncomeStatementDto {
  return {
    header: toStatementHeaderDto(report.header),
    cashBasis: toCashBasisExplanationDto(report.cashBasis),
    revenue: toIncomeStatementSectionDto(report.revenue),
    salesReturns: toStatementFigureDto(report.salesReturns),
    salesDiscounts: toStatementFigureDto(report.salesDiscounts),
    netSales: toStatementFigureDto(report.netSales),
    netSalesNote: report.netSalesNote,
    costOfGoodsSold: toIncomeStatementSectionDto(report.costOfGoodsSold),
    cogsNote: report.cogsNote,
    grossProfit: toStatementFigureDto(report.grossProfit),
    // Not money, so deliberately not `toMoneyString`: a percentage is a
    // ratio and forcing it through the money formatter would imply it is
    // an amount in the reporting currency.
    grossProfitMarginPercent:
      report.grossProfitMargin === null ? null : report.grossProfitMargin.toFixed(2),
    operatingExpenses: toIncomeStatementSectionDto(report.operatingExpenses),
    operatingIncome: toStatementFigureDto(report.operatingIncome),
    otherIncome: toIncomeStatementSectionDto(report.otherIncome),
    otherExpenses: toIncomeStatementSectionDto(report.otherExpenses),
    incomeBeforeTax: toStatementFigureDto(report.incomeBeforeTax),
    incomeTaxExpense: toStatementFigureDto(report.incomeTaxExpense),
    incomeTaxNote: report.incomeTaxNote,
    netIncome: toStatementFigureDto(report.netIncome),
  };
}

// ── Cash Flow Statement (FR-154) ─────────────────────────────────────────
//
// Every figure goes through `toStatementFigureDto`, which is what puts the
// parentheses on the negatives (RS-11) server-side. That matters more here
// than on any other statement: half the lines on a cash flow statement are
// money leaving, and a client that decided the bracket for itself would be
// the second place in the product where that convention lives.

function toCashFlowLineDto(line: CashFlowLine): CashFlowLineDto {
  return {
    accountId: line.accountId,
    accountCode: line.accountCode,
    label: line.label,
    figure: toStatementFigureDto(line.figure),
  };
}

function toCashFlowSectionDto(section: CashFlowSection): CashFlowSectionDto {
  return {
    activity: section.activity,
    title: section.title,
    lines: section.lines.map(toCashFlowLineDto),
    total: toStatementFigureDto(section.total),
    note: section.note,
  };
}

function toDirectCashFlowDto(direct: DirectCashFlow): DirectCashFlowDto {
  return {
    presentationNote: direct.presentationNote,
    operating: toCashFlowSectionDto(direct.operating),
    investing: toCashFlowSectionDto(direct.investing),
    financing: toCashFlowSectionDto(direct.financing),
    unclassified: toCashFlowSectionDto(direct.unclassified),
    netChangeInCash: toStatementFigureDto(direct.netChangeInCash),
  };
}

function toIndirectCashFlowDto(indirect: IndirectCashFlow): IndirectCashFlowDto {
  return {
    presentationNote: indirect.presentationNote,
    netIncome: toStatementFigureDto(indirect.netIncome),
    nonCashAdjustments: toCashFlowSectionDto(indirect.nonCashAdjustments),
    reclassifiedItems: toCashFlowSectionDto(indirect.reclassifiedItems),
    workingCapitalChanges: toCashFlowSectionDto(indirect.workingCapitalChanges),
    operatingTotal: toStatementFigureDto(indirect.operatingTotal),
    investing: toCashFlowSectionDto(indirect.investing),
    financing: toCashFlowSectionDto(indirect.financing),
    unclassified: toCashFlowSectionDto(indirect.unclassified),
    netChangeInCash: toStatementFigureDto(indirect.netChangeInCash),
  };
}

function toCashFlowComparisonDto(
  row: CashFlowPresentationComparison,
): CashFlowPresentationComparisonDto {
  return {
    activity: row.activity,
    label: row.label,
    direct: toStatementFigureDto(row.direct),
    indirect: toStatementFigureDto(row.indirect),
    difference: toStatementFigureDto(row.difference),
    explanation: row.explanation,
  };
}

export function toCashFlowStatementDto(report: CashFlowStatementReport): CashFlowStatementDto {
  return {
    header: toStatementHeaderDto(report.header),
    beginningCash: toStatementFigureDto(report.beginningCash),
    endingCash: toStatementFigureDto(report.endingCash),
    direct: toDirectCashFlowDto(report.direct),
    indirect: toIndirectCashFlowDto(report.indirect),
    comparison: report.comparison.map(toCashFlowComparisonDto),
    presentationsAgree: toStatementTieOutDto(report.presentationsAgree),
    movementTieOut: toStatementTieOutDto(report.movementTieOut),
    endingCashTieOut: toStatementTieOutDto(report.endingCashTieOut),
    notes: [...report.notes],
  };
}

function toOwnerRetainedEarningsLineDto(
  owner: OwnerRetainedEarningsLine,
): OwnerRetainedEarningsLineDto {
  return {
    founderId: owner.founderId,
    founderName: owner.founderName,
    beginningBalance: toStatementFigureDto(owner.beginningBalance),
    earningsAllocated: toStatementFigureDto(owner.earningsAllocated),
    distributions: toStatementFigureDto(owner.distributions),
    otherMovements: toStatementFigureDto(owner.otherMovements),
    endingBalance: toStatementFigureDto(owner.endingBalance),
  };
}

export function toStatementOfRetainedEarningsDto(
  report: StatementOfRetainedEarningsReport,
): StatementOfRetainedEarningsDto {
  return {
    header: toStatementHeaderDto(report.header),
    beginningRetainedEarnings: toStatementFigureDto(report.beginningRetainedEarnings),
    netIncome: toStatementFigureDto(report.netIncome),
    distributions: toStatementFigureDto(report.distributions),
    otherMovements: toStatementFigureDto(report.otherMovements),
    endingRetainedEarnings: toStatementFigureDto(report.endingRetainedEarnings),
    formula: report.formula,
    rollForwardTiesOut: report.rollForwardTiesOut,
    owners: report.owners.map(toOwnerRetainedEarningsLineDto),
    bridge: {
      fromStatement: report.bridge.fromStatement,
      fromPeriodStart: toIsoString(report.bridge.fromPeriodStart),
      fromPeriodEnd: toIsoString(report.bridge.fromPeriodEnd),
      netIncomeConsumed: toPresentedMoneyDto(report.bridge.netIncomeConsumed),
      toStatement: report.bridge.toStatement,
      toAsOf: toIsoString(report.bridge.toAsOf),
      retainedEarningsProduced: toPresentedMoneyDto(report.bridge.retainedEarningsProduced),
      explanation: report.bridge.explanation,
    },
    notes: [...report.notes],
  };
}

function toStatementTieOutsDto(tieOuts: StatementTieOuts): StatementTieOutsDto {
  return {
    netIncome: toStatementTieOutDto(tieOuts.netIncome),
    equityMovement: toStatementTieOutDto(tieOuts.equityMovement),
    cash: toStatementTieOutDto(tieOuts.cash),
    balanceSheet: toStatementTieOutDto(tieOuts.balanceSheet),
    allAgree: tieOuts.allAgree,
  };
}

export function toFinancialStatementsDto(
  report: FinancialStatementsReport,
): FinancialStatementsDto {
  return {
    incomeStatement: toIncomeStatementDto(report.incomeStatement),
    statementOfRetainedEarnings: toStatementOfRetainedEarningsDto(
      report.statementOfRetainedEarnings,
    ),
    balanceSheet: toBalanceSheetDto(report.balanceSheet),
    tieOuts: toStatementTieOutsDto(report.tieOuts),
  };
}

function toFounderEquityStatementLineDto(
  line: FounderEquityStatementLine,
): FounderEquityStatementLineDto {
  return {
    date: toIsoString(line.date),
    referenceNumber: line.referenceNumber,
    entryType: line.entryType,
    amount: toMoneyString(line.amount),
    runningBalance: toMoneyString(line.runningBalance),
  };
}

export function toFounderEquityStatementDto(
  statement: FounderEquityStatement,
): FounderEquityStatementDto {
  return {
    founderId: statement.founderId,
    founderName: statement.founderName,
    capitalEntries: statement.capitalEntries.map(toFounderEquityStatementLineDto),
    profitShareEntries: statement.profitShareEntries.map(toFounderEquityStatementLineDto),
    closingCapital: toMoneyString(statement.closingCapital),
    closingProfitShare: toMoneyString(statement.closingProfitShare),
  };
}

function toProfitAndLossLineDto(line: ProfitAndLossLine): ProfitAndLossLineDto {
  return {
    accountCode: line.accountCode,
    accountName: line.accountName,
    amount: toMoneyString(line.amount),
  };
}

export function toProfitAndLossDto(report: ProfitAndLossReport): ProfitAndLossDto {
  return {
    startDate: toIsoString(report.startDate),
    endDate: toIsoString(report.endDate),
    revenueLines: report.revenueLines.map(toProfitAndLossLineDto),
    totalRevenue: toMoneyString(report.totalRevenue),
    expenseLines: report.expenseLines.map(toProfitAndLossLineDto),
    totalExpense: toMoneyString(report.totalExpense),
    operatingProfit: toMoneyString(report.operatingProfit),
    otherIncomeLines: report.otherIncomeLines.map(toProfitAndLossLineDto),
    totalOtherIncome: toMoneyString(report.totalOtherIncome),
    otherExpenseLines: report.otherExpenseLines.map(toProfitAndLossLineDto),
    totalOtherExpense: toMoneyString(report.totalOtherExpense),
    netProfit: toMoneyString(report.netProfit),
  };
}

export function toVatSummaryDto(report: VatSummaryReport): VatSummaryDto {
  return {
    startDate: toIsoString(report.startDate),
    endDate: toIsoString(report.endDate),
    vatCollected: toMoneyString(report.vatCollected),
    vatPayableBalance: toMoneyString(report.vatPayableBalance),
  };
}
