import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { containsRuleId, findRuleIds, findTier1Terms } from './tier1-terms.js';
import {
  collectErrorMessages,
  describeErrorCopyViolations,
  extractErrorMessages,
  findErrorCopyViolations,
  resolveUserFacingErrorClasses,
} from './user-facing-error-strings.js';

/**
 * Document 8 §13.3 rule V-01, enforced on the half of the product the web
 * side's DOM guard cannot see.
 *
 * The backend's error `message` IS interface copy: every dialog in
 * `apps/web` renders a failed request as
 * `{error instanceof ApiError ? error.message : 'Something went wrong.'}`.
 * `apps/web/src/mode/tier1-terms.ts` walks a RENDERED tree, so it can only
 * ever judge strings some test actually put on screen — and an error message
 * exists only after one specific request has failed in one specific way.
 * This suite reads the source instead, so it judges every message, including
 * the ones no test has ever provoked.
 *
 * Per R-09 / TR-VER-02 the guard has to be shown FAILING on something, or it
 * is only an assertion that today's code happens to be clean. `describe('the
 * check itself can fail')` below feeds it violations and proves each one is
 * caught.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const API_ROOT = resolve(HERE, '../..');
const SERVICES_DIR = resolve(API_ROOT, 'src/services');
const ERRORS_DIR = resolve(API_ROOT, 'src/errors');

const userFacingClasses = resolveUserFacingErrorClasses(ERRORS_DIR);

/** A snippet is scanned exactly as a real service file would be. */
function scan(source: string) {
  return findErrorCopyViolations(extractErrorMessages(source, 'snippet.ts', userFacingClasses));
}

describe('user-facing error copy in apps/api/src/services', () => {
  it('contains no Tier 1 accounting term and no internal rule id', () => {
    const violations = findErrorCopyViolations(
      collectErrorMessages(SERVICES_DIR, ERRORS_DIR, API_ROOT),
    );
    expect(
      violations,
      violations.length === 0
        ? ''
        : `Backend error messages are shown to the user verbatim, so Document 8 §13.3 V-01 ` +
            `applies to them. ${violations.length} message(s) break it:\n` +
            describeErrorCopyViolations(violations),
    ).toEqual([]);
  });

  it('actually scanned the services directory rather than finding nothing to check', () => {
    // A guard that silently scans zero files passes forever. This pins the
    // scan to a floor that only a deliberate deletion could go under.
    const messages = collectErrorMessages(SERVICES_DIR, ERRORS_DIR, API_ROOT);
    expect(messages.length).toBeGreaterThan(200);
    expect(new Set(messages.map((m) => m.file)).size).toBeGreaterThan(20);
  });

  it('treats every AppError subclass as user-facing, and nothing else', () => {
    // The response body carries `error.message` for AppErrors only; a plain
    // Error is replaced with "Something went wrong. Please try again."
    expect(userFacingClasses.has('AppError')).toBe(true);
    expect(userFacingClasses.has('ValidationError')).toBe(true);
    expect(userFacingClasses.has('NotFoundError')).toBe(true);
    expect(userFacingClasses.has('ConflictError')).toBe(true);
    // Transitive: IntegrityRuleViolationError → AppError, and the ledger
    // errors extend IntegrityRuleViolationError in a different file.
    expect(userFacingClasses.has('IntegrityRuleViolationError')).toBe(true);
    expect(userFacingClasses.has('FiscalPeriodLockedError')).toBe(true);
    expect(userFacingClasses.has('Error')).toBe(false);
  });
});

describe('the check itself can fail (R-09 / TR-VER-02)', () => {
  it('catches a Tier 1 term in a plain string message', () => {
    const violations = scan(
      `throw new ValidationError('A journal entry must have at least one line');`,
    );
    expect(violations).toHaveLength(1);
    expect(violations[0]?.tier1Terms).toContain('journal');
  });

  it('catches an internal rule id in a message', () => {
    const violations = scan(
      `throw new ValidationError('A reversal entry can never be reversed (BR-02)');`,
    );
    expect(violations).toHaveLength(1);
    expect(violations[0]?.ruleIds).toEqual(['BR-02']);
  });

  it('catches a three-digit requirement id, not only the two-digit rules', () => {
    expect(scan(`throw new ValidationError('Reopening needs a reason (FR-144)');`)).toHaveLength(1);
  });

  it('catches a term inside a template literal, around a substitution', () => {
    const violations = scan('throw new NotFoundError(`Journal entry ${id} does not exist`);');
    expect(violations[0]?.tier1Terms).toContain('journal');
  });

  it('catches a term in the far half of a concatenated message', () => {
    // Long copy is wrapped with `+` to fit the line limit, and the offending
    // word is as likely to land in the second fragment as the first.
    const violations = scan(
      `throw new ConflictError(
         'This invoice has never been recorded, so there is no balance ' +
           'to credit.',
       );`,
    );
    expect(violations[0]?.tier1Terms).toContain('credit');
  });

  it('catches a term in either branch of a ternary message', () => {
    const violations = scan(
      `throw new ValidationError(
         cancelled ? 'This was already cancelled' : 'Its ledger entry is immutable',
       );`,
    );
    expect(violations[0]?.tier1Terms).toContain('ledger');
  });

  it('catches a term in the message property of the AppError base constructor', () => {
    const violations = scan(
      `throw new AppError({
         message: 'That entry cannot be a settlement posting.',
         statusCode: 500,
         code: 'X',
       });`,
    );
    expect(violations[0]?.tier1Terms).toContain('posting');
  });

  it('catches an inflected form, not only the citation form', () => {
    expect(scan(`throw new ValidationError('The amount was debited twice');`)).toHaveLength(1);
    expect(scan(`throw new ValidationError('Two journals were created');`)).toHaveLength(1);
  });

  it('does NOT fire on a plain Error, whose message never reaches the user', () => {
    // The global handler discards it and sends "Something went wrong." —
    // scanning it would force developer diagnostics to be written as
    // interface copy for an audience that never sees them.
    expect(scan(`throw new Error('journal entry ledger debit credit BR-02');`)).toEqual([]);
  });

  it('does not fire on the rewritten copy that replaced those messages', () => {
    expect(
      scan(
        `throw new ValidationError('This record is empty. Add at least one line before saving it.');`,
      ),
    ).toEqual([]);
  });
});

describe('vocabulary', () => {
  it('keeps the web guard\'s "credit card" carve-out, and only that', () => {
    expect(findTier1Terms('Add the credit card you keep money on')).toEqual([]);
    expect(findTier1Terms('This will credit the account')).toContain('credit');
  });

  it('does not mistake a word that merely contains a Tier 1 term', () => {
    // Word boundaries: creditor / contract / postal are ordinary words.
    expect(findTier1Terms('The creditor signed a contract and used a postal address')).toEqual([]);
  });

  it('does not mistake a reference number the product prints for a rule id', () => {
    // JE-2026-000001, INV-2026-000001 and BILL-2026-000001 are shown to the
    // user on purpose; a looser pattern would flag every one of them.
    expect(containsRuleId('Nothing was recorded under reference JE-2026-000001')).toBe(false);
    expect(findRuleIds('Invoice INV-2026-000004 is settled')).toEqual([]);
    expect(findRuleIds('Bill BILL-2026-000012 is settled')).toEqual([]);
  });

  it('finds the rule ids that really are rule ids', () => {
    expect(findRuleIds('BR-02 and PL-01 and INV-14 and FR-144')).toEqual([
      'BR-02',
      'PL-01',
      'INV-14',
      'FR-144',
    ]);
  });
});
