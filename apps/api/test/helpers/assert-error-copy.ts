import { expect } from 'vitest';
import { AppError } from '../../src/errors/AppError.js';
import { containsRuleId, findRuleIds, findTier1Terms } from '../lint/tier1-terms.js';

/**
 * Assertions for a rejected request, written against the error's STRUCTURE
 * rather than against its sentence.
 *
 * ── Why this exists ─────────────────────────────────────────────────────
 *
 * A test that reads `rejects.toThrow(/every cent of it must be allocated/)`
 * is pinned to a sentence, and that is the wrong thing to pin. It breaks on
 * every rewording — which is how a copy change becomes a red suite — and it
 * proves nothing about the property the rule actually cares about. The two
 * failure modes it allows are the interesting ones:
 *
 *   - it passes when the message merely CONTAINS the phrase, even if the
 *     figure in it is wrong, or the rule id leaked back in beside it;
 *   - a bare `.toThrow()` passes on ANY throw at all, including a broken
 *     fixture, a moved seed account, or a `TypeError` from the test's own
 *     setup. The rule it names could stop being enforced entirely and the
 *     test stays green.
 *
 * So these helpers assert three separable things:
 *
 *   1. WHICH rule fired — via `details.rule`, the structured field the rule
 *      ids moved onto. Stable across any rewording, and it is the only
 *      thing that distinguishes "the rule rejected this" from "something
 *      threw".
 *   2. WHAT the message must convey — the figures and names it has to name,
 *      passed as substrings, never as the whole sentence.
 *   3. That the message is still fit to SHOW a user — no Tier 1 accounting
 *      term (Document 8 §13.3 V-01) and no internal rule id.
 *
 * (3) is the runtime counterpart to `test/lint/error-copy.test.ts`, and it
 * catches what the source scan cannot: a message assembled at runtime, where
 * the offending word arrives through a `${…}` hole the static scan reads as
 * an opaque placeholder.
 */

export interface UserFacingErrorExpectation {
  /** The `code` on the AppError, e.g. `VALIDATION_ERROR`. */
  code?: string;
  /** The internal rule id, which must live on `details`, never in the text. */
  rule?: string;
  /**
   * Structured fields the error must carry on `details` — the discriminator
   * that says WHICH rule refused, for the rules that have no rule id of
   * their own (e.g. `{ problem: 'BOTH_SIDES', line: 2 }`). Matched with
   * `toMatchObject`, so extra fields are allowed.
   */
  details?: Record<string, unknown>;
  /** HTTP status the handler will send. */
  statusCode?: number;
  /**
   * Substrings the message must contain — the figures and names the user
   * needs in order to act. Give the smallest fragment that pins the fact
   * (`'৳ 100'`), never the sentence around it.
   */
  mentions?: (string | RegExp)[];
}

/**
 * Asserts a caught value is a user-facing error carrying the expected rule
 * and facts, in copy fit to put on a screen.
 */
export function expectUserFacingError(
  error: unknown,
  expectation: UserFacingErrorExpectation = {},
): asserts error is AppError {
  expect(
    error,
    `expected an AppError, got: ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`,
  ).toBeInstanceOf(AppError);
  const appError = error as AppError;

  if (expectation.code !== undefined) expect(appError.code).toBe(expectation.code);
  if (expectation.statusCode !== undefined) {
    expect(appError.statusCode).toBe(expectation.statusCode);
  }

  if (expectation.details !== undefined) {
    expect(
      appError.details,
      `${appError.name} must carry ${JSON.stringify(expectation.details)} on details, so the ` +
        `rule that refused is identified by contract rather than by its sentence. details was: ` +
        JSON.stringify(appError.details),
    ).toMatchObject(expectation.details);
  }

  if (expectation.rule !== undefined) {
    expect(
      appError.details,
      `${appError.name} must carry rule "${expectation.rule}" on details so the message is free ` +
        `to be reworded. details was: ${JSON.stringify(appError.details)}`,
    ).toMatchObject({ rule: expectation.rule });
  }

  for (const fragment of expectation.mentions ?? []) {
    if (typeof fragment === 'string') {
      expect(
        appError.message,
        `message must state ${JSON.stringify(fragment)} so the user can act on it`,
      ).toContain(fragment);
    } else {
      expect(appError.message).toMatch(fragment);
    }
  }

  expectMessageIsShowable(appError.message);
}

/**
 * The message is fit to render verbatim in a dialog: no Tier 1 term, no
 * internal identifier. Split out so a test can apply it to a message it
 * obtained some other way.
 */
export function expectMessageIsShowable(message: string): void {
  const tier1 = findTier1Terms(message);
  expect(
    tier1,
    `Document 8 §13.3 V-01 — this message is rendered to the user verbatim and must contain no ` +
      `Tier 1 term. Found ${tier1.join(', ')} in: ${JSON.stringify(message)}`,
  ).toEqual([]);
  expect(
    containsRuleId(message),
    `internal rule id ${findRuleIds(message).join(', ')} leaked into user copy: ` +
      JSON.stringify(message),
  ).toBe(false);
}

/** Awaits a rejection and returns it, so the assertions above can inspect it. */
export async function captureError(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    (value) => {
      throw new Error(
        `expected the call to reject, but it resolved with: ${JSON.stringify(value)?.slice(0, 200)}`,
      );
    },
    (error: unknown) => error,
  );
}

/** The synchronous form, for pure functions like `validateLines`. */
export function captureThrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('expected the call to throw, but it returned normally');
}
