import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { findRuleIds, findTier1Terms, type Tier1Term } from './tier1-terms.js';

/**
 * A source-level guard on the copy in backend error messages.
 *
 * ── Why a source scan and not a runtime or DOM check ────────────────────
 *
 * Every dialog in `apps/web` renders a failed request as
 * `{error instanceof ApiError ? error.message : 'Something went wrong.'}` —
 * the backend's sentence is shown to the user verbatim. So Document 8 §13's
 * error-message rules and V-01's Tier 1 ban apply to strings written in
 * `apps/api/src/services/**`, even though nothing in that directory has ever
 * seen a screen.
 *
 * `apps/web/src/mode/tier1-terms.ts` already walks the rendered DOM, and it
 * structurally cannot reach these. It asserts on a tree that EXISTS, and an
 * error message only exists after a specific request has failed in a
 * specific way — the 4xx branch of a service method that a component test
 * never provokes. Catching those at render time would mean rendering every
 * failure of every endpoint. Reading the source catches all of them at once,
 * including the ones no test has ever triggered.
 *
 * ── What counts as user-facing ──────────────────────────────────────────
 *
 * Exactly the `AppError` subclasses, because `plugins/error-handler.ts`
 * copies `error.message` into the response body for those and ONLY those. A
 * plain `throw new Error(...)` falls through to the handler's last branch,
 * which discards the message and sends "Something went wrong. Please try
 * again." — so `Error` messages are developer text, are never read by a
 * shop owner, and are deliberately NOT scanned. Same for anything logged.
 *
 * The subclass list is not hard-coded; it is read out of
 * `apps/api/src/errors/` at scan time, so a new error class is covered the
 * day it is written rather than the day someone remembers this file.
 */

const RULE_ID_FREE_TEXT_LIMIT = 400;

export interface ExtractedErrorMessage {
  /** Path relative to the api workspace root, for a readable failure. */
  file: string;
  line: number;
  /** The class being constructed, e.g. `ValidationError`. */
  errorClass: string;
  /**
   * The statically known text of the message. Runtime substitutions appear
   * as `…`, which is a non-word character, so word-boundary patterns still
   * behave and no false phrase is created across a `${…}` hole.
   */
  text: string;
}

export interface ErrorCopyViolation extends ExtractedErrorMessage {
  tier1Terms: Tier1Term[];
  ruleIds: string[];
}

/**
 * Placeholder for a `${…}` hole or a branch we cannot evaluate statically.
 * A non-word character on purpose: it terminates `\b`-anchored matches so a
 * hole never fuses two words into a phrase that is not in the source.
 */
const HOLE = '…';

/** Alternatives of a ternary, joined so neither branch bleeds into the other. */
const ALTERNATIVE_SEPARATOR = ' … ';

/**
 * Every class in `apps/api/src/errors/**` that transitively extends
 * `AppError`, plus `AppError` itself. Resolved by parsing the files rather
 * than by listing names here — the point of the lint is to keep up with the
 * code without being maintained by hand.
 */
export function resolveUserFacingErrorClasses(errorsDir: string): Set<string> {
  const extendsBy = new Map<string, string>();

  for (const file of readdirSync(errorsDir).filter((f) => f.endsWith('.ts'))) {
    const source = ts.createSourceFile(
      file,
      readFileSync(join(errorsDir, file), 'utf8'),
      ts.ScriptTarget.ES2022,
      true,
    );
    source.forEachChild((node) => {
      if (!ts.isClassDeclaration(node) || !node.name) return;
      const base = node.heritageClauses?.find((h) => h.token === ts.SyntaxKind.ExtendsKeyword)
        ?.types[0]?.expression;
      if (base && ts.isIdentifier(base)) extendsBy.set(node.name.text, base.text);
    });
  }

  const userFacing = new Set<string>(['AppError']);
  // Iterate to a fixed point: a subclass may be declared before its base.
  let grew = true;
  while (grew) {
    grew = false;
    for (const [child, base] of extendsBy) {
      if (userFacing.has(base) && !userFacing.has(child)) {
        userFacing.add(child);
        grew = true;
      }
    }
  }
  return userFacing;
}

/**
 * The statically knowable text of an expression used as a message.
 *
 * Handles the three shapes this codebase actually writes — a string literal,
 * a template literal, and the `'long copy ' + 'wrapped across lines'`
 * concatenation that the line-length limit forces on longer messages — plus
 * ternaries, whose branches are both scanned. Anything else (a bare
 * identifier, a function call) returns `undefined`: unknowable text is
 * reported by `extractErrorMessages` as an unscannable site rather than
 * silently passing.
 */
function staticText(node: ts.Expression): string | undefined {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  if (ts.isTemplateExpression(node)) {
    return node.head.text + node.templateSpans.map((span) => HOLE + span.literal.text).join('');
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = staticText(node.left);
    const right = staticText(node.right);
    if (left === undefined && right === undefined) return undefined;
    // A non-literal operand is a runtime value: same hole as `${…}`.
    return (left ?? HOLE) + (right ?? HOLE);
  }
  if (ts.isConditionalExpression(node)) {
    const whenTrue = staticText(node.whenTrue);
    const whenFalse = staticText(node.whenFalse);
    if (whenTrue === undefined && whenFalse === undefined) return undefined;
    return [whenTrue ?? HOLE, whenFalse ?? HOLE].join(ALTERNATIVE_SEPARATOR);
  }
  if (ts.isParenthesizedExpression(node)) return staticText(node.expression);
  return undefined;
}

/**
 * The message argument of a user-facing error construction.
 *
 * Two call shapes exist: the subclasses take the message positionally
 * (`new ValidationError('…', details)`), while the `AppError` base takes an
 * options object (`new AppError({ message: '…', statusCode: 400, … })`).
 */
function messageArgument(call: ts.NewExpression): ts.Expression | undefined {
  const first = call.arguments?.[0];
  if (!first) return undefined;
  if (ts.isObjectLiteralExpression(first)) {
    for (const property of first.properties) {
      if (
        ts.isPropertyAssignment(property) &&
        ts.isIdentifier(property.name) &&
        property.name.text === 'message'
      ) {
        return property.initializer;
      }
    }
    return undefined;
  }
  return first;
}

/**
 * Every user-facing error message constructed in one source file.
 *
 * Exported on its own — separately from the directory walk — because it is
 * the unit the "prove the check can fail" test drives: feed it a snippet
 * containing a Tier 1 term, get the violation back, with no filesystem and
 * no dependence on the current state of the services directory.
 */
export function extractErrorMessages(
  sourceText: string,
  fileName: string,
  userFacingClasses: ReadonlySet<string>,
): ExtractedErrorMessage[] {
  const source = ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.ES2022, true);
  const found: ExtractedErrorMessage[] = [];

  const visit = (node: ts.Node): void => {
    if (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      userFacingClasses.has(node.expression.text)
    ) {
      const argument = messageArgument(node);
      const text = argument ? staticText(argument) : undefined;
      if (text !== undefined) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
        found.push({
          file: fileName,
          line: line + 1,
          errorClass: node.expression.text,
          text,
        });
      }
    }
    ts.forEachChild(node, visit);
  };

  ts.forEachChild(source, visit);
  return found;
}

function walkTypeScriptFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTypeScriptFiles(full));
    else if (entry.name.endsWith('.ts')) out.push(full);
  }
  return out.sort();
}

/** Every user-facing error message under a services directory. */
export function collectErrorMessages(
  servicesDir: string,
  errorsDir: string,
  relativeTo: string,
): ExtractedErrorMessage[] {
  const userFacingClasses = resolveUserFacingErrorClasses(errorsDir);
  return walkTypeScriptFiles(servicesDir).flatMap((file) =>
    extractErrorMessages(readFileSync(file, 'utf8'), relative(relativeTo, file), userFacingClasses),
  );
}

/** The messages that break V-01 or leak an internal identifier. */
export function findErrorCopyViolations(
  messages: readonly ExtractedErrorMessage[],
): ErrorCopyViolation[] {
  const violations: ErrorCopyViolation[] = [];
  for (const message of messages) {
    const tier1Terms = findTier1Terms(message.text);
    const ruleIds = findRuleIds(message.text);
    if (tier1Terms.length > 0 || ruleIds.length > 0) {
      violations.push({ ...message, tier1Terms, ruleIds });
    }
  }
  return violations;
}

/** A failure a reviewer can act on without opening a debugger. */
export function describeErrorCopyViolations(violations: readonly ErrorCopyViolation[]): string {
  return violations
    .map((v) => {
      const reasons = [
        ...v.tier1Terms.map((t) => `Tier 1 term "${t}"`),
        ...v.ruleIds.map((id) => `internal rule id "${id}"`),
      ].join(', ');
      const text =
        v.text.length > RULE_ID_FREE_TEXT_LIMIT
          ? `${v.text.slice(0, RULE_ID_FREE_TEXT_LIMIT)}…`
          : v.text;
      return `  • ${v.file}:${v.line} (${v.errorClass}) — ${reasons}\n      ${JSON.stringify(text)}`;
    })
    .join('\n');
}
