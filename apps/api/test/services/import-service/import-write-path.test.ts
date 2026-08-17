import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { ValidationError } from '../../../src/errors/AppError.js';
import type { ImportWriteContext } from '../../../src/repositories/import-unit-of-work/types.js';
import { ImportServiceImpl } from '../../../src/services/import-service/import.service.js';
import {
  BASIS_TREATMENTS,
  treatmentOf,
} from '../../../src/services/report-service/basis/cash-basis-lens.js';
import {
  IMPORT_KINDS,
  IMPORT_SOURCE_TYPE,
  LEDGER_WRITING_KINDS,
} from '../../../src/services/import-service/types.js';

/**
 * The importer's WRITE PATH, proved without a database.
 *
 * Two different kinds of proof live here, and neither needs Postgres:
 *
 *   1. A SOURCE GUARD. The importer must never suspend a database trigger.
 *      That is a claim about what the code contains, and reading the source
 *      is the only way to check it that cannot be satisfied by a code path
 *      no test happens to reach.
 *   2. THE ATOMICITY CONTRACT, against a fake unit of work. "Never
 *      half-commit" is two properties of this service — one transaction for
 *      the whole file, and no swallowing of a failure inside it — and both
 *      are properties of the calls it makes, not of the database.
 *
 * The scenario suite (`import.service.test.ts`) then exercises the same
 * paths against a real ledger with every trigger live.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const IMPORT_SERVICE_DIR = resolve(HERE, '../../../src/services/import-service');
const IMPORT_UNIT_OF_WORK_DIR = resolve(HERE, '../../../src/repositories/import-unit-of-work');

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return path.endsWith('.ts') ? [path] : [];
  });
}

/**
 * The LIVE CODE of a file, with every comment removed.
 *
 * Load-bearing, and this guard proved it on its own first run: the importer
 * NAMES `session_replication_role` and `bypassTriggersForTest` in prose, in
 * two places, to say that it does not use them and why. A scan over raw
 * source flags exactly the comments that document the rule — which would
 * leave a choice between deleting the reasoning and deleting the guard.
 */
function liveCode(path: string): string {
  return stripComments(readFileSync(path, 'utf8'));
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/**
 * The three source rules, as predicates over a string — so the guards below
 * can be run against the real files AND against snippets that break them.
 *
 * R-09 / TR-VER-02: a check nobody can make fail is worse than a missing
 * one, because it occupies the slot where the real check would go and
 * reports PASS forever. A source scan is especially prone to that — a
 * regexp with one wrong character passes on every file in the repository
 * and would pass on the violation too.
 */
const RULES = {
  suspendsATrigger: (source: string) =>
    /session_replication_role/i.test(stripComments(source)) ||
    /bypassTriggersForTest/.test(stripComments(source)) ||
    /ALTER\s+TABLE[^;]*DISABLE\s+TRIGGER/i.test(stripComments(source)),
  writesTheLedgerDirectly: (source: string) =>
    /journalRepository\.create\b/.test(stripComments(source)) ||
    /journalLineRepository\.create\b/.test(stripComments(source)),
  hardCodesAnAccountCode: (source: string) =>
    stripComments(source)
      .split('\n')
      .some((line) => /['"`][1-7]\d{3}['"`]/.test(line)),
};

/** Which file each ledger-writing kind's handler lives in. */
const KIND_FILE: Record<string, string> = {
  OPENING_BALANCES: 'opening-balances',
  TRANSACTIONS: 'transactions',
};

/**
 * ── The cash-basis treatment of an imported entry ──────────────────────
 *
 * `BASIS_TREATMENTS` classifies every `sourceType` the codebase writes, and
 * an unclassified one does not throw — it falls through to being RETAINED.
 * That is the safe direction and it is SILENT, so a recognition that never
 * reached the table becomes a wrong figure on a cash-basis report with
 * nothing anywhere pointing at it.
 *
 * `IMPORT` is classified, and RETAIN is right for it — `IMPORT_SOURCE_TYPE`
 * carries the argument in full, and in particular why stamping an imported
 * row as `INVOICE` would make a cash-basis report LOSE the revenue rather
 * than re-time it.
 *
 * But "right for it" is right for THE KINDS THAT EXIST. One treatment for
 * the whole source type is defensible only while every ledger-writing import
 * is a plain two-sided entry with no settlement anywhere in this system to
 * pair with. An invoice or receipt import would end that — and nothing about
 * adding one would naturally lead its author to a table in the reporting
 * engine.
 *
 * So the set is PINNED. Adding a ledger-writing kind fails here, and the
 * failure is the decision arriving on time rather than a year later on a
 * report nobody can explain.
 */
describe('an imported entry is treated correctly on a cash basis', () => {
  it("classifies the importer's provenance rather than falling through to the default", () => {
    expect(IMPORT_SOURCE_TYPE in BASIS_TREATMENTS).toBe(true);
    expect(treatmentOf(IMPORT_SOURCE_TYPE)).toBe('RETAIN');
  });

  it('pins the ledger-writing kinds, so a new one has to answer this question', () => {
    // If this fails because a kind was added, the question to answer is:
    // does it create something a RECEIPT or PAYMENT later settles INSIDE
    // this system? If yes, `IMPORT` can no longer be one treatment and the
    // importer needs a source type per kind. If no — a plain two-sided
    // entry, dated when it happened — extend this list and say so.
    expect([...LEDGER_WRITING_KINDS].sort()).toEqual(['OPENING_BALANCES', 'TRANSACTIONS']);

    // The other three write no ledger entry at all, so they have no
    // treatment to be wrong about: a customer appears on no report of income.
    const registerKinds = IMPORT_KINDS.filter((kind) => !LEDGER_WRITING_KINDS.includes(kind));
    expect([...registerKinds].sort()).toEqual(['CHART_OF_ACCOUNTS', 'CLIENTS', 'VENDORS']);
  });

  it('stamps that one provenance and nothing else, in every kind that posts', () => {
    const stamped = new Set<string>();
    for (const kind of LEDGER_WRITING_KINDS) {
      const source = readFileSync(
        resolve(IMPORT_SERVICE_DIR, 'kinds', `${KIND_FILE[kind]!}.ts`),
        'utf8',
      );
      for (const match of stripComments(source).matchAll(/sourceType:\s*([A-Za-z_'][^,\n]*)/g)) {
        stamped.add(match[1]!.trim());
      }
    }
    // One symbol, in both handlers. A literal here — or a second string —
    // would be a kind quietly claiming a different provenance from the one
    // the treatment table was reasoned about.
    expect([...stamped]).toEqual(['IMPORT_SOURCE_TYPE']);
  });
});

describe('the source guards can fail (R-09)', () => {
  it('catches a trigger suspension in any of its three spellings', () => {
    expect(
      RULES.suspendsATrigger(
        'await tx.$executeRawUnsafe("SET session_replication_role = \'replica\'");',
      ),
    ).toBe(true);
    expect(RULES.suspendsATrigger('await bypassTriggersForTest(tx);')).toBe(true);
    expect(RULES.suspendsATrigger('ALTER TABLE journal_entries DISABLE TRIGGER trg_10;')).toBe(
      true,
    );
    expect(RULES.suspendsATrigger('await posting.postWithinTransaction(ctx, input);')).toBe(false);
  });

  it('ignores the same words in prose, which is why the importer can explain itself', () => {
    expect(RULES.suspendsATrigger('// Never uses session_replication_role — see the header.')).toBe(
      false,
    );
    expect(
      RULES.suspendsATrigger('/* bypassTriggersForTest exists for tests only. */\nconst a = 1;'),
    ).toBe(false);
  });

  it('catches a write that goes round the posting gateway', () => {
    expect(RULES.writesTheLedgerDirectly('await ctx.journalRepository.create(data);')).toBe(true);
    expect(RULES.writesTheLedgerDirectly('await ctx.journalLineRepository.create(line);')).toBe(
      true,
    );
    expect(RULES.writesTheLedgerDirectly('await ctx.accountRepository.create(data);')).toBe(false);
  });

  it('catches an account code written into the importer, and allows one read from a file', () => {
    expect(RULES.hardCodesAnAccountCode("const bank = byCode.get('1100');")).toBe(true);
    expect(RULES.hardCodesAnAccountCode('const account = byCode.get(row.accountCode);')).toBe(
      false,
    );
    // Prose may quote a code to explain something; live code may not.
    expect(RULES.hardCodesAnAccountCode("// resolves to '1100' in this chart")).toBe(false);
  });
});

describe('the importer never weakens a database defence', () => {
  const files = [...sourceFiles(IMPORT_SERVICE_DIR), ...sourceFiles(IMPORT_UNIT_OF_WORK_DIR)];

  it('scanned the importer rather than finding nothing to check', () => {
    // A guard that silently scans zero files passes forever. This is the
    // same reasoning `error-copy.test.ts` pins its own directory with.
    expect(files.length).toBeGreaterThan(6);
    expect(files.some((path) => path.endsWith('import.service.ts'))).toBe(true);
    expect(files.some((path) => path.endsWith('transactions.ts'))).toBe(true);
  });

  /**
   * `session_replication_role = replica` turns EVERY trigger off for the
   * session — Trigger 1's balance check, Trigger 3's money floor, and
   * Trigger 10's fiscal period lock with them. It exists in this codebase
   * for exactly one purpose: `bypassTriggersForTest`, which manufactures the
   * corrupt states the verification engine is supposed to detect.
   *
   * An importer is the single most tempting place to reach for it — a file
   * of two hundred historical rows WILL hit a trigger, and switching them
   * off makes the failure go away. It would also make the fiscal period lock
   * advisory, which is the one thing TR-PER-01 says it must never be:
   * "enforced by a database trigger, not only in service code — because
   * IMPORTS, scheduled jobs and future code paths must all be covered".
   */
  it('contains no way to suspend a trigger, anywhere in its source', () => {
    expect(files.filter((path) => RULES.suspendsATrigger(readFileSync(path, 'utf8')))).toEqual([]);
  });

  /**
   * The importer is not a second write gateway (A1). Every journal entry it
   * posts goes through Journal Posting Service, which is "the only code path
   * allowed to construct journal entries".
   *
   * Checked at the source, because the way this rule gets broken is not a
   * deliberate decision — it is one handler reaching for the repository it
   * already has in its context, on a day when `postWithinTransaction` looked
   * like one call too many.
   */
  it('writes no journal entry or line except through the posting gateway', () => {
    expect(
      files.filter((path) => RULES.writesTheLedgerDirectly(readFileSync(path, 'utf8'))),
    ).toEqual([]);
  });

  /** R-11 / TR-COA-01: no engine finds an account by its code. The importer
   * reads codes FROM THE USER'S FILE — that is its whole job — but it must
   * never carry one of its own. */
  it('carries no hard-coded account code of its own', () => {
    const offenders: string[] = [];
    for (const path of files) {
      for (const line of liveCode(path).split('\n')) {
        if (RULES.hardCodesAnAccountCode(line)) offenders.push(`${path}: ${line.trim()}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

// ── The atomicity contract, against a fake unit of work ─────────────────

/** A context with nothing real behind it. Every handler this suite reaches
 * fails before touching it, or is stubbed; a call to anything unstubbed
 * throws, which is what makes an accidental read visible. */
function fakeContext(overrides: Partial<ImportWriteContext> = {}): ImportWriteContext {
  const unreachable = (name: string) =>
    new Proxy(
      {},
      {
        get: () => () => {
          throw new Error(`the importer read ${name} on a path that should not reach it`);
        },
      },
    );
  return {
    journalRepository: unreachable('journalRepository'),
    journalLineRepository: unreachable('journalLineRepository'),
    accountRepository: { findMany: async () => [] } as never,
    clientRepository: { findMany: async () => [], create: async () => ({}) } as never,
    vendorRepository: unreachable('vendorRepository'),
    moneyAccountRepository: unreachable('moneyAccountRepository'),
    fiscalPeriodRepository: unreachable('fiscalPeriodRepository'),
    ...overrides,
  } as ImportWriteContext;
}

describe('never half-commits (PRD §33)', () => {
  it('opens ONE transaction for the whole file, not one per row', async () => {
    // Two hundred rows posted through two hundred separate transactions is
    // two hundred separate commits, and a failure at row 150 leaves 149 of
    // them in the ledger with no record of which. The count is the property.
    const created: string[] = [];
    let transactions = 0;
    const service = new ImportServiceImpl(
      {
        runSerializable: async (fn) => {
          transactions += 1;
          return fn(
            fakeContext({
              clientRepository: {
                findMany: async () => [],
                create: async (data: { name: string }) => {
                  created.push(data.name);
                  return data;
                },
              } as never,
            }),
          );
        },
      },
      { publish: vi.fn() } as never,
    );

    const result = await service.commit({
      kind: 'CLIENTS',
      fileName: 'clients.csv',
      csvContent: 'Customer Name\nOne\nTwo\nThree\n',
      createdByFounderId: 'founder-1',
    });

    expect(transactions).toBe(1);
    expect(created).toEqual(['One', 'Two', 'Three']);
    expect(result.createdCount).toBe(3);
  });

  it('lets a failure mid-file escape, so the transaction it is in rolls back', async () => {
    // The rollback itself belongs to `runSerializableWrite`, which nine
    // units of work already depend on. What this service owes is not to
    // swallow the failure — a caught error here would mean the callback
    // returning normally, and a normal return is a COMMIT.
    const publish = vi.fn();
    let returnedNormally = false;
    const service = new ImportServiceImpl(
      {
        runSerializable: async (fn) => {
          const value = await fn(
            fakeContext({
              clientRepository: {
                findMany: async () => [],
                create: async (data: { name: string }) => {
                  if (data.name === 'Two') throw new Error('the database refused this row');
                  return data;
                },
              } as never,
            }),
          );
          returnedNormally = true;
          return value;
        },
      },
      { publish } as never,
    );

    await expect(
      service.commit({
        kind: 'CLIENTS',
        fileName: 'clients.csv',
        csvContent: 'Customer Name\nOne\nTwo\nThree\n',
        createdByFounderId: 'founder-1',
      }),
    ).rejects.toThrow(/the database refused this row/);

    expect(returnedNormally).toBe(false);
    // §33 requires the import to be recorded as one event. A failed import
    // is not an import, and an event announcing one that never landed would
    // put a row count and a checksum in the audit trail for writes that do
    // not exist.
    expect(publish).not.toHaveBeenCalled();
  });

  it('never reaches the writing step when any row is invalid', async () => {
    // `apply` is not merely skipped — it is unreachable. The plan is blocked
    // and `commit` throws before it, which is why a handler's `apply` is
    // allowed to have no validation of its own.
    const create = vi.fn();
    const publish = vi.fn();
    const service = new ImportServiceImpl(
      {
        runSerializable: async (fn) =>
          fn(
            fakeContext({
              clientRepository: { findMany: async () => [], create } as never,
            }),
          ),
      },
      { publish } as never,
    );

    await expect(
      service.commit({
        kind: 'CLIENTS',
        fileName: 'clients.csv',
        // The middle row has a phone and NO NAME, which is an ERROR. It
        // needs the second column: a row whose only cell is blank is an
        // empty line, and the reader skips those before anything sees them.
        csvContent: 'Customer Name,Phone\nOne,01711000000\n,01711000001\nThree,01711000002\n',
        createdByFounderId: 'founder-1',
      }),
    ).rejects.toThrow(ValidationError);

    expect(create).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  it('carries the per-row report on the refusal, not just a message', async () => {
    // A commit that refuses gives the caller exactly what a dry-run would
    // have — the same rows, the same numbers — so a user who committed
    // without dry-running first is not sent back to run one.
    const service = new ImportServiceImpl(
      {
        runSerializable: async (fn) =>
          fn(fakeContext({ clientRepository: { findMany: async () => [] } as never })),
      },
      { publish: vi.fn() } as never,
    );

    const error = await service
      .commit({
        kind: 'CLIENTS',
        fileName: 'clients.csv',
        csvContent: 'Customer Name,Phone\nOne,01711000000\n,01711000001\n',
        createdByFounderId: 'founder-1',
      })
      .catch((caught: unknown) => caught as ValidationError);

    const details = (error as ValidationError & { details?: { plan?: { issues: unknown[] } } })
      .details;
    expect(details?.plan?.issues).toHaveLength(1);
  });
});

describe('the dry-run and the commit share one validation path', () => {
  /**
   * The property FR-200's dry-run is worth having for.
   *
   * Asserted by RUNNING BOTH over the same file against the same fake books
   * and requiring the reports to be identical, rather than by inspecting the
   * code for a shared call. A future refactor that gave the commit its own
   * copy of a rule would still pass a structural check and would fail this.
   */
  it('a dry-run and a refused commit produce the same report, row for row', async () => {
    const unitOfWork = {
      runSerializable: async (fn: (ctx: ImportWriteContext) => Promise<unknown>) =>
        fn(fakeContext({ clientRepository: { findMany: async () => [] } as never })),
    };
    const service = new ImportServiceImpl(unitOfWork as never, { publish: vi.fn() } as never);
    const input = {
      kind: 'CLIENTS' as const,
      fileName: 'clients.csv',
      csvContent: 'Customer Name,Phone\nOne,01711000000\n,01711000001\nThree,01711000002\n',
    };

    const plan = await service.dryRun(input);
    const error = await service
      .commit({ ...input, createdByFounderId: 'founder-1' })
      .catch((caught: unknown) => caught as ValidationError);
    const committedPlan = (error as ValidationError & { details?: { plan?: typeof plan } }).details
      ?.plan;

    expect(plan.blocked).toBe(true);
    expect(committedPlan?.issues).toEqual(plan.issues);
    expect(committedPlan?.errorCount).toBe(plan.errorCount);
    expect(committedPlan?.rows).toEqual(plan.rows);
    expect(committedPlan?.contentHash).toBe(plan.contentHash);
  });

  it('the dry-run rolls its transaction back rather than returning from it', async () => {
    // The one difference between the two paths, and it is the ONLY one:
    // everything above the rollback is byte-for-byte what a commit does.
    let returnedNormally = false;
    const service = new ImportServiceImpl(
      {
        runSerializable: async (fn) => {
          const value = await fn(
            fakeContext({ clientRepository: { findMany: async () => [] } as never }),
          );
          returnedNormally = true;
          return value;
        },
      },
      { publish: vi.fn() } as never,
    );

    const plan = await service.dryRun({
      kind: 'CLIENTS',
      fileName: 'clients.csv',
      csvContent: 'Customer Name\nOne\n',
    });

    expect(plan.blocked).toBe(false);
    // A normal return would COMMIT. The dry-run leaves through a throw,
    // which is what makes it dry.
    expect(returnedNormally).toBe(false);
  });
});
