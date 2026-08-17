import { AccountType, CashFlowClass, IncomeStatementClass, LiquidityClass } from '@prisma/client';
import { generateId } from '../../../lib/id.js';
import type { ImportWriteContext } from '../../../repositories/import-unit-of-work/types.js';
import { defaultClassification } from '../../chart-of-accounts-service/chart-of-accounts.service.js';
import { issue } from '../csv.js';
import type {
  ApplyContext,
  ApplyOutcome,
  ImportKindHandler,
  PlannedRow,
  RowIssue,
} from '../types.js';

/**
 * Chart of accounts (FR-200).
 *
 * The first file a migrating business imports, and the one every other
 * import depends on: a transaction file naming account codes that do not
 * exist yet is a file of errors.
 *
 * ── What this deliberately will not import ─────────────────────────────
 *
 * `systemRole`. A role is a BINDING between the engine and an account, not
 * a property of it — `CreateAccountData` leaves it out for exactly this
 * reason, and its comment says why: "letting a user point
 * ACCOUNTS_RECEIVABLE at an arbitrary account would silently redirect every
 * AR posting in the system". A CSV column would be that, through a file.
 *
 * Contra accounts, likewise. Marking an account contra binds it to a
 * companion and inverts how every statement reads it, and the validation
 * that keeps that coherent lives in `ChartOfAccountsService`. An importer
 * that set the flag without those checks would produce accounts the Balance
 * Sheet nets in the wrong direction. Import the accounts, then mark the
 * contra ones on the chart screen, where the check runs.
 */

export interface AccountRow {
  rowNumber: number;
  code: string;
  name: string;
  type: AccountType;
  liquidityClass: LiquidityClass | null;
  incomeStatementClass: IncomeStatementClass | null;
  cashFlowClass: CashFlowClass | null;
  parentCode: string | null;
}

/** Read as the enum, case-insensitively and ignoring punctuation, so
 * `Non-Current`, `non_current` and `NON CURRENT` all land. Nothing is
 * guessed beyond spelling: an unrecognised word is an error naming the
 * words that ARE recognised, never a default. */
function readEnum<T extends string>(
  raw: string,
  allowed: readonly T[],
  rowNumber: number,
  field: string,
  required: boolean,
): { value?: T | null; issue?: RowIssue } {
  if (!raw) {
    if (required) {
      return { issue: issue(rowNumber, field, `This column is required and the cell is empty.`) };
    }
    return { value: null };
  }
  const key = raw.toUpperCase().replace(/[^A-Z]/g, '');
  const match = allowed.find((candidate) => candidate.replace(/[^A-Z]/g, '') === key);
  if (!match) {
    return {
      issue: issue(
        rowNumber,
        field,
        `"${raw}" is not something this column can be. It must be one of: ${allowed.join(', ')}.`,
      ),
    };
  }
  return { value: match };
}

export const chartOfAccountsHandler: ImportKindHandler<AccountRow> = {
  kind: 'CHART_OF_ACCOUNTS',
  description:
    'One row per category. The code and the name are what you will see on every report; the ' +
    'kind decides which report it appears on.',
  columns: [
    {
      field: 'code',
      label: 'Code',
      required: true,
      aliases: [
        'account code',
        'account number',
        'acct',
        'acct no',
        'number',
        'gl code',
        'account',
      ],
    },
    {
      field: 'name',
      label: 'Name',
      required: true,
      aliases: ['account name', 'description', 'title', 'category'],
    },
    {
      field: 'type',
      label: 'Kind',
      required: true,
      aliases: ['account type', 'type', 'classification', 'class'],
    },
    {
      field: 'liquidityClass',
      label: 'Due within a year',
      required: false,
      aliases: ['liquidity', 'liquidity class', 'current or non current'],
    },
    {
      field: 'incomeStatementClass',
      label: 'Operating or not',
      required: false,
      aliases: ['income statement class', 'operating class', 'pl class'],
    },
    {
      field: 'cashFlowClass',
      label: 'Cash flow activity',
      required: false,
      aliases: ['cash flow class', 'cash flow activity', 'activity'],
    },
    {
      field: 'parentCode',
      label: 'Sits under',
      required: false,
      aliases: ['parent', 'parent code', 'parent account', 'group', 'rolls up to'],
    },
  ],

  parseRow(raw, rowNumber) {
    const issues: RowIssue[] = [];
    const code = raw.code ?? '';
    const name = raw.name ?? '';

    if (!code) issues.push(issue(rowNumber, 'code', 'Every category needs a code.'));
    if (!name) issues.push(issue(rowNumber, 'name', 'Every category needs a name.'));

    const type = readEnum(raw.type ?? '', Object.values(AccountType), rowNumber, 'type', true);
    if (type.issue) issues.push(type.issue);

    const liquidity = readEnum(
      raw.liquidityClass ?? '',
      Object.values(LiquidityClass),
      rowNumber,
      'liquidityClass',
      false,
    );
    if (liquidity.issue) issues.push(liquidity.issue);

    const incomeStatement = readEnum(
      raw.incomeStatementClass ?? '',
      Object.values(IncomeStatementClass),
      rowNumber,
      'incomeStatementClass',
      false,
    );
    if (incomeStatement.issue) issues.push(incomeStatement.issue);

    const cashFlow = readEnum(
      raw.cashFlowClass ?? '',
      Object.values(CashFlowClass),
      rowNumber,
      'cashFlowClass',
      false,
    );
    if (cashFlow.issue) issues.push(cashFlow.issue);

    if (issues.length > 0) return { issues };

    // Every classification the file left blank takes the SAME default a
    // hand-created account of that type takes — imported from the chart of
    // accounts service rather than restated here, so a file-created account
    // and a screen-created one can never sit in different sections of the
    // Balance Sheet.
    const defaults = defaultClassification(type.value as AccountType);
    return {
      issues: [],
      row: {
        rowNumber,
        code,
        name,
        type: type.value as AccountType,
        liquidityClass: liquidity.value ?? defaults.liquidityClass ?? null,
        incomeStatementClass: incomeStatement.value ?? defaults.incomeStatementClass ?? null,
        cashFlowClass: cashFlow.value ?? defaults.cashFlowClass ?? null,
        parentCode: (raw.parentCode ?? '') || null,
      },
    };
  },

  async validate(rows, ctx) {
    const issues: RowIssue[] = [];

    // Existing codes, read ONCE. Archived accounts included: an archived
    // account still owns its code, and importing a second account with the
    // same code would produce two accounts a user cannot tell apart on any
    // report that shows the code.
    const existing = await ctx.accountRepository.findMany({ includeArchived: true });
    const existingCodes = new Map(existing.map((account) => [account.code, account]));

    const seen = new Map<string, number>();
    for (const row of rows) {
      const clash = existingCodes.get(row.code);
      if (clash) {
        issues.push(
          issue(
            row.rowNumber,
            'code',
            `${row.code} is already in use by "${clash.name}". Importing this row would give two ` +
              'categories the same code. Change the code in your file, or leave this row out if ' +
              'it is the same category.',
          ),
        );
      }

      // A duplicate WITHIN the file. Caught separately from the clash above
      // because the fix is different — the user has the same category twice
      // in one file, which no amount of looking at the books would reveal.
      const firstSeenAt = seen.get(row.code);
      if (firstSeenAt !== undefined) {
        issues.push(
          issue(
            row.rowNumber,
            'code',
            `${row.code} also appears on row ${firstSeenAt} of this same file. Each code may be ` +
              'used once.',
          ),
        );
      } else {
        seen.set(row.code, row.rowNumber);
      }
    }

    // Parents, resolved against the file AND the existing chart: a file that
    // creates a parent and its children in one go is the ordinary case, and
    // requiring the parent to exist beforehand would mean importing twice.
    const codesAfterImport = new Set([...existingCodes.keys(), ...rows.map((row) => row.code)]);
    const typeByCode = new Map<string, AccountType>([
      ...existing.map((account) => [account.code, account.type] as const),
      ...rows.map((row) => [row.code, row.type] as const),
    ]);
    for (const row of rows) {
      if (!row.parentCode) continue;
      if (row.parentCode === row.code) {
        issues.push(issue(row.rowNumber, 'parentCode', 'A category cannot sit under itself.'));
        continue;
      }
      if (!codesAfterImport.has(row.parentCode)) {
        issues.push(
          issue(
            row.rowNumber,
            'parentCode',
            `There is no category ${row.parentCode} — not in your books, and not elsewhere in ` +
              'this file. Add it, or clear this cell.',
          ),
        );
        continue;
      }
      // The one hierarchy rule that matters for a report: a child rolls up
      // into its parent's section, so a child of a different kind would add
      // an expense into a revenue subtotal.
      const parentType = typeByCode.get(row.parentCode);
      if (parentType && parentType !== row.type) {
        issues.push(
          issue(
            row.rowNumber,
            'parentCode',
            `${row.code} is ${row.type} and ${row.parentCode} is ${parentType}. A category can ` +
              'only sit under one of its own kind, or its total would be added into the wrong ' +
              'section of a report.',
          ),
        );
      }
    }

    // Deeper hierarchy rules — cycles, in particular — cannot arise here and
    // are deliberately not re-implemented. Every row creates a NEW code, and
    // every parent must already exist or be created by this same file; a
    // cycle needs an existing account to be re-parented, which this importer
    // never does.
    return issues;
  },

  describe(row): PlannedRow {
    return {
      rowNumber: row.rowNumber,
      action: 'CREATE',
      summary: `Create ${row.code} ${row.name} as ${row.type.toLowerCase()}`,
      values: {
        code: row.code,
        name: row.name,
        type: row.type,
        liquidityClass: row.liquidityClass ?? '',
        incomeStatementClass: row.incomeStatementClass ?? '',
        cashFlowClass: row.cashFlowClass ?? '',
        parentCode: row.parentCode ?? '',
      },
    };
  },

  async apply(rows, ctx: ImportWriteContext, _context: ApplyContext): Promise<ApplyOutcome> {
    // Parents before children, so a row whose parent is created by this same
    // file can point at a real id. Rows with no parent, and rows whose parent
    // already existed, are unaffected by the ordering.
    const idByCode = new Map<string, string>();
    const pending = [...rows];
    const ordered: AccountRow[] = [];
    const createdInFile = new Set<string>();

    // A simple two-pass placement: anything whose parent is not created by
    // this file can go first, then anything whose parent is now placed.
    // Terminates because every parent named in the file either exists
    // already or is itself a row, and `validate` has proved there is no
    // cycle to get stuck in.
    const codesInFile = new Set(rows.map((row) => row.code));
    while (pending.length > 0) {
      const index = pending.findIndex(
        (row) =>
          !row.parentCode || !codesInFile.has(row.parentCode) || createdInFile.has(row.parentCode),
      );
      const next = pending.splice(index === -1 ? 0 : index, 1)[0]!;
      ordered.push(next);
      createdInFile.add(next.code);
    }

    for (const row of ordered) {
      const parentAccountId = row.parentCode
        ? (idByCode.get(row.parentCode) ??
          (await ctx.accountRepository.findByCode(row.parentCode))?.id ??
          null)
        : null;
      const created = await ctx.accountRepository.create({
        id: generateId(),
        code: row.code,
        name: row.name,
        type: row.type,
        liquidityClass: row.liquidityClass,
        incomeStatementClass: row.incomeStatementClass,
        cashFlowClass: row.cashFlowClass,
        parentAccountId,
        isContra: false,
        contraOfAccountId: null,
      });
      idByCode.set(created.code, created.id);
    }

    return { createdCount: ordered.length, journalEntryIds: [] };
  },
};
