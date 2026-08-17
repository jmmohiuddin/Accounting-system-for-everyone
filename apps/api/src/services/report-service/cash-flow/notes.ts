/**
 * Every sentence this statement prints, written once, in the backend.
 *
 * A6: the client computes nothing and phrases nothing. A Cash Flow
 * Statement is the statement a reader is most likely to misread — profit
 * and cash differ, and the whole point of the report is to say why — so the
 * explanations are part of the report rather than something a React
 * component remembers to add.
 */

export const DIRECT_PRESENTATION_NOTE =
  'The direct presentation lists the money that actually moved: what came in, what went out, ' +
  'and what each amount was for. Each line is the account the money moved against, so a line ' +
  'reads as a category of receipt or payment rather than as a total somebody assembled.';

export const INDIRECT_PRESENTATION_NOTE =
  'The indirect presentation starts from the profit for the period and works back to the money. ' +
  'It is the same period and the same books as the direct presentation, reached a different way, ' +
  'and it must arrive at the same change in cash. Where the two differ on a single section but ' +
  'agree on the total, something moved value between sections without moving money — equipment ' +
  'bought on terms rather than paid for is the usual cause.';

export const PROFIT_IS_NOT_CASH_NOTE =
  'Profit is not cash, and the gap between them is what this statement exists to explain. A ' +
  'period can be profitable and still lose money — every taka of profit tied up in an unpaid ' +
  'invoice, in equipment, or in a loan repayment is profit that is not in the bank.';

export const NEGATIVE_IS_NOT_AN_ERROR_NOTE =
  'A negative figure in any section is a fact about the period, not a fault. Money leaving to ' +
  'buy equipment or to repay a loan is exactly what those sections are for, and a business that ' +
  'is growing routinely shows money going out faster than it comes in.';

export const NO_UNCLASSIFIED_MOVEMENT_NOTE =
  'Every taka that moved in this period was placed in one of the three sections above. Nothing ' +
  'has been left out of the figures.';

export const UNCLASSIFIED_MOVEMENT_NOTE =
  'The money below moved, and the accounts it moved against say nothing about which kind of ' +
  'activity it belongs to. It is shown here rather than dropped, so the sections above plus ' +
  'this one still add up to the change in the bank, wallet and cash balances. Giving each ' +
  'account named here an operating, investing or financing classification moves the amount into ' +
  'the section it belongs to and empties this one.';

export const INDIRECT_RESIDUAL_NOTE =
  'A charge that moved no money — depreciation is the usual one — is added back to profit here, ' +
  'and its matching balance-sheet account is left out of the sections above, so the two cancel. ' +
  'When they do not cancel exactly, the leftover is shown on this line: it means one half of a ' +
  'non-cash pair carries an activity classification and the other does not.';

/**
 * Why the heading names the basis it does (INV-18).
 *
 * Written without the word for that basis, deliberately: it is one of the
 * fourteen terms §13.3 bans outright in Simple mode (V-01), and this note is
 * shown to every reader. The idea survives the constraint intact — a reader
 * who needs the term has the heading itself, which states it.
 */
export const BASIS_NOTE_REASON =
  'Every figure here is money that actually moved. The books behind it are not kept that way, ' +
  'though: they count work when it happens rather than when the money does, and the profit the ' +
  'other view of this statement starts from is that kind of profit. The heading names the basis ' +
  'of the books it was drawn from, which is the only claim it can honestly make.';

/** The section captions, in accounting vocabulary. The web layer supplies
 * the Simple wording; both modes show the same figures (D4, RS-08). */
export const OPERATING_TITLE = 'Cash Flows from Operating Activities';
export const INVESTING_TITLE = 'Cash Flows from Investing Activities';
export const FINANCING_TITLE = 'Cash Flows from Financing Activities';
export const UNCLASSIFIED_TITLE = 'Movements Not Classified to an Activity';
export const NON_CASH_ADJUSTMENTS_TITLE = 'Adjustments for Items That Moved No Cash';
export const RECLASSIFIED_TITLE = 'Items Reported Under Investing or Financing';
export const WORKING_CAPITAL_TITLE = 'Changes in Working Capital';
