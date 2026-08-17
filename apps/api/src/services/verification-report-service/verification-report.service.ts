import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../../repositories/shared/query-client.js';
import { runLedgerVerification } from '../../verification/ledger-verification.js';
import type { CheckResult } from '../../verification/types.js';
import type {
  UserVerificationReport,
  VerificationFinding,
  VerificationReportService,
} from './types.js';

/**
 * Plain-language wording per check, keyed by the engine's stable check id.
 *
 * Two sentences each, deliberately: one saying what was checked in terms of
 * the user's own business, one saying what it means. Written to GAC-06 — no
 * "debit", "credit", "journal" or account code appears in any of them, which
 * is why they read as prose about money rather than as accounting.
 *
 * A check with no entry here still renders, using the engine's own name and
 * message. Missing prose degrades the report; it must never hide a finding.
 */
const WORDING: Record<string, { title: string; pass: string; fail: string }> = {
  'journal-entries-balanced': {
    title: 'Every record has two matching sides',
    pass: 'Every transaction you have recorded accounts for where the money came from and where it went, and the two agree exactly.',
    fail: 'At least one transaction does not account for both sides of the money. Until this is resolved, any report built from your records may be wrong.',
  },
  'system-wide-debits-equal-credits': {
    title: 'Your books balance as a whole',
    pass: 'Taken together, everything recorded in your books balances to the paisa.',
    fail: 'Taken as a whole, your books do not balance. This is the broadest check there is, and no report derived from these records can be trusted while it fails.',
  },
  'no-orphan-journal-lines': {
    title: 'Nothing is recorded in isolation',
    pass: 'Every amount in your books belongs to a complete transaction.',
    fail: 'Some amounts exist without the transaction they belong to. Their value is counted in your totals but cannot be explained.',
  },
  'no-orphan-references': {
    title: 'Everything points at something real',
    pass: 'Every customer, supplier, account and money location referenced by your records actually exists.',
    fail: 'Some records point at a customer, supplier or account that no longer exists, so they cannot be fully explained.',
  },
  'reference-numbers-valid': {
    title: 'Every transaction has a unique, unbroken reference',
    pass: 'Each transaction carries its own reference number, in sequence, with none missing or repeated.',
    fail: 'The transaction reference numbers are not intact. A gap or a repeat makes it impossible to show that nothing was removed.',
  },
  'cash-ties-to-money-locations': {
    title: 'Your money balances agree with your records',
    pass: 'The cash your books report holding is exactly the sum of what your banks, wallets and cash boxes each hold, worked out two independent ways.',
    fail: 'The cash your books report holding does not match the sum of your individual money locations. One of the two is wrong, so treat both as unreliable until this is resolved.',
  },
  'owner-attribution-consistent': {
    title: "Every owner's money is recorded against that owner",
    pass: "Every amount sitting in an owner's stake is recorded against the owner it belongs to, so what each owner is shown is complete.",
    fail: "At least one amount sits in an owner's stake without saying which owner it belongs to. Your books still balance, but that money is left out of what the owner is shown, so their stake reads lower than it is.",
  },
  'accounting-equation-holds': {
    title: 'What you own matches what you owe plus what is yours',
    pass: 'Everything the business owns is fully accounted for by what it owes others and what belongs to the owners, to the paisa.',
    fail: 'What the business owns does not match what it owes plus what belongs to the owners. This is the most fundamental check there is, and nothing derived from these records can be relied on while it fails.',
  },
  'system-roles-on-coherent-types': {
    title: 'Every account is being used for what it is',
    pass: 'Each account with a special job — the one holding what customers owe you, the one holding tax, and the rest — is set up as the right kind of account for that job.',
    fail: 'At least one account with a special job is set up as the wrong kind of account. Reports decide where a figure belongs from exactly this, so a figure may be appearing in the wrong place, or in no place at all.',
  },
  'no-negative-cash': {
    title: 'No money location has gone below zero',
    pass: 'You have never recorded spending more from a bank, wallet or cash box than it held.',
    fail: 'At least one money location has gone below zero, which means something was recorded as spent that was not there to spend.',
  },
  'no-postings-into-locked-periods': {
    title: 'Closed months have stayed closed',
    pass: 'Nothing has been added to a month after you closed it, so the figures you have already reported still hold.',
    fail: 'Something was recorded into a month after that month was closed. Any statement you produced for that month no longer matches your records.',
  },
  // These last two were the report's only gap, and it was the worst kind:
  // both fall back to the engine's own text, which names retained earnings,
  // net income and distributions and prints account codes — so the two
  // checks with NO prose were the two whose raw wording was least readable.
  // The fallback at `toFinding` is deliberate and stays; what was missing
  // was the prose that keeps it from ever being reached for these two.
  'temporary-accounts-zero-after-close': {
    title: 'Closed months have been fully wrapped up',
    pass: 'For every month you have closed, the sales, costs and owner withdrawals recorded in it were rolled into the profit your business has built up, leaving nothing behind.',
    fail: 'At least one month you closed still has sales, costs or owner withdrawals sitting in it, never rolled up. The result you were shown for that month and the profit your business has actually built up no longer agree.',
  },
  'retained-earnings-roll-forward': {
    title: 'Each closed month added the right amount to your profit',
    pass: 'For every month you have closed, the profit kept in the business grew by exactly what that month made, less whatever the owners took out.',
    fail: 'For at least one month you closed, the profit kept in the business did not move by what that month made, less what the owners took out. Either the result for that month or the running total is wrong, and any report covering that month is unreliable until it is resolved.',
  },
  // INV-18. Prose is not optional for this one either: the engine's own
  // wording for it names settlements and attribution, and the fallback at
  // `toFinding` would put both on a Simple-Mode screen.
  'report-basis-correctly-applied': {
    title: 'Your reports can be read either way — by work done, or by money moved',
    pass: 'Every amount received and every amount paid is recorded in a way that lets a report count income when you earned it, or count it when the money actually arrived, with nothing counted twice and nothing left out.',
    fail: 'At least one amount received or paid is recorded in a way the money-moved view of your reports cannot handle — it would either be counted twice or disappear from that view entirely. Your ordinary reports are unaffected; the money-moved version of them is not.',
  },
  // INV-10's third leg. Prose is not optional here either, and this one has
  // a second reason: it is the one check that WARNS in normal use, and
  // `toFinding` deliberately answers a WARNING with the engine's own message
  // rather than with reassuring prose that would not be true. So the
  // engine's warning message is written to this same rule at source — no
  // account numbers, no amounts, no vocabulary a reader has to have learned.
  'cash-flow-ties-to-cash': {
    title: 'Every report agrees on how much money you hold',
    pass: 'Three separate ways of working out what you hold — adding up where the money went, reading what your records say you own, and counting each bank, wallet and cash box — all reach the same figure.',
    fail: 'Two of your reports would show different amounts of the same money. One of them is wrong, and the figures alone cannot say which, so treat both as unreliable until this is resolved.',
  },
};

/**
 * Stated on EVERY report, pass or fail. AC-078 is explicit that some errors
 * are structurally invisible to these checks, and FR-63 requires the product
 * to say so rather than let a clean report imply more than it proves. An
 * integrity report that overstates its reach is worse than no report,
 * because it is believed.
 */
const LIMITATIONS = [
  'These checks prove your records are internally consistent — that they add up and hold together.',
  'They cannot tell whether a transaction was recorded against the wrong customer, supplier or category.',
  'They cannot tell whether a transaction was left out entirely, or entered twice.',
  'They cannot tell whether an amount you typed matches the receipt it came from.',
];

function toFinding(check: CheckResult): VerificationFinding {
  const wording = WORDING[check.id];
  if (!wording) {
    // Degrade rather than hide. A check the wording table has not caught up
    // with must still appear — silently dropping it would make the report
    // claim a clean bill of health it did not verify.
    return {
      id: check.id,
      status: check.status,
      title: check.name,
      plainLanguage: check.message,
    };
  }
  return {
    id: check.id,
    status: check.status,
    title: wording.title,
    // A WARNING is not a pass. It gets the engine's own message rather than
    // the reassuring prose, because the reassurance would not be true.
    plainLanguage:
      check.status === 'PASS'
        ? wording.pass
        : check.status === 'FAIL'
          ? wording.fail
          : check.message,
  };
}

export class VerificationReportServiceImpl implements VerificationReportService {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async run(): Promise<UserVerificationReport> {
    const report = await runLedgerVerification(this.db);
    const findings = report.checks.map(toFinding);
    const { pass, fail, warning, overallStatus } = report.summary;

    const headline =
      overallStatus === 'PASS'
        ? 'Your books are internally consistent.'
        : overallStatus === 'WARNING'
          ? 'Your books are consistent, with something worth a look.'
          : 'Something in your books does not add up.';

    const summary =
      overallStatus === 'PASS'
        ? `All ${pass} checks passed. Everything you have recorded adds up, balances, and can be traced back to where it came from.`
        : overallStatus === 'WARNING'
          ? `${pass} checks passed and ${warning} raised a warning. Nothing is broken, but the warnings below are worth reading.`
          : `${fail} of ${findings.length} checks failed. Each failure is described below. Until they are resolved, treat any report built from these records with caution.`;

    return {
      generatedAt: report.generatedAt,
      overallStatus,
      headline,
      summary,
      passed: pass,
      failed: fail,
      warnings: warning,
      findings,
      limitations: LIMITATIONS,
    };
  }
}

export const verificationReportService = new VerificationReportServiceImpl();
