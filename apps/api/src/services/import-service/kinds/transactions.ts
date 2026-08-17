import { Prisma, type Account } from '@prisma/client';
import type { ImportWriteContext } from '../../../repositories/import-unit-of-work/types.js';
import { journalPostingService } from '../../journal-posting/journal-posting.service.js';
import type { JournalPostingService } from '../../journal-posting/types.js';
import { issue, parseAmount, parseDate } from '../csv.js';
import { IMPORT_SOURCE_TYPE } from '../types.js';
import { buildPeriodGuard } from './period-guard.js';
import type {
  ApplyContext,
  ApplyOutcome,
  ImportKindHandler,
  PlannedRow,
  RowIssue,
} from '../types.js';

/**
 * Historical transactions (FR-200) — the import that puts a business's past
 * into the ledger.
 *
 * ── One row is one LINE, not one transaction ───────────────────────────
 *
 * A transaction is two-sided and often more than two-sided, and a CSV is
 * flat. So each row carries one side, and rows sharing a REFERENCE are one
 * entry. That is the shape every accounting package exports a journal in,
 * which is the point: the file a founder already has should import.
 *
 * The alternative — one row per transaction with a "from" and a "to"
 * column — reads more easily and cannot express a split at all. A receipt
 * settling three invoices, a sale with a discount on it, a payment with tax
 * withheld: all of them have three or more sides, and all of them are
 * ordinary. A format that cannot carry them would send the user to the
 * manual entry screen for exactly the transactions that are most tedious to
 * re-key.
 *
 * ── Everything posts through Journal Posting Service (A1) ──────────────
 *
 * `postWithinTransaction` on the importer's own open transaction. The
 * importer is not a second write gateway: it does not touch
 * `journal_entries` or `journal_lines`, it does not assemble a reference
 * number, and every trigger fires on every row it writes.
 *
 * ── Entry type ─────────────────────────────────────────────────────────
 *
 * `MANUAL_JOURNAL`, for every entry. It is the one posting path whose lines
 * the caller chooses, and it is on Trigger 2's allow-list precisely because
 * such an entry may legitimately touch equity — which a file of historical
 * transactions certainly does, since capital introduced and drawings taken
 * are among the first things a migrating business has to bring across.
 * Reading an entry type from the file was considered and rejected: the
 * types carry posting rules the importer would then be choosing on the
 * user's behalf from a spelling in a spreadsheet.
 */

export interface TransactionLineRow {
  rowNumber: number;
  reference: string;
  date: Date;
  description: string | null;
  accountCode: string;
  debit: Prisma.Decimal;
  credit: Prisma.Decimal;
  moneyAccountName: string | null;
}

const CASH_ROLES = new Set(['CASH', 'BANK', 'MOBILE_WALLET']);

function isCashAccount(account: Account): boolean {
  return account.systemRole !== null && CASH_ROLES.has(account.systemRole);
}

/** Rows sharing a reference, in file order. A `Map` preserves insertion
 * order, so entries are grouped without losing the order the user wrote
 * them in — which is the order their own reference numbers are in. */
function groupByReference(rows: readonly TransactionLineRow[]): Map<string, TransactionLineRow[]> {
  const groups = new Map<string, TransactionLineRow[]>();
  for (const row of rows) {
    const group = groups.get(row.reference);
    if (group) group.push(row);
    else groups.set(row.reference, [row]);
  }
  return groups;
}

export function buildTransactionsHandler(
  posting: JournalPostingService = journalPostingService,
): ImportKindHandler<TransactionLineRow> {
  return {
    kind: 'TRANSACTIONS',
    description:
      'One row per side of each transaction. Rows that share a reference are one transaction, ' +
      'and each transaction must have its two sides adding up to the same amount.',
    columns: [
      {
        field: 'reference',
        label: 'Reference',
        required: true,
        aliases: [
          'ref',
          'entry',
          'entry no',
          'entry number',
          'transaction',
          'transaction id',
          'voucher',
          'voucher no',
          'doc',
          'document number',
          'je',
        ],
      },
      {
        field: 'date',
        label: 'Date',
        required: true,
        aliases: ['transaction date', 'entry date', 'posted', 'posting date', 'value date'],
      },
      {
        field: 'description',
        label: 'Description',
        required: false,
        aliases: ['narration', 'details', 'memo', 'particulars', 'note', 'notes'],
      },
      {
        field: 'accountCode',
        label: 'Category code',
        required: true,
        aliases: ['account', 'account code', 'account number', 'gl code', 'code', 'acct'],
      },
      { field: 'debit', label: 'Debit', required: false, aliases: ['dr', 'debit amount', 'in'] },
      {
        field: 'credit',
        label: 'Credit',
        required: false,
        aliases: ['cr', 'credit amount', 'out'],
      },
      {
        field: 'moneyAccountName',
        label: 'Money location',
        required: false,
        aliases: [
          'money account',
          'bank',
          'bank account',
          'wallet',
          'cash box',
          'paid from',
          'received into',
        ],
      },
    ],

    parseRow(raw, rowNumber) {
      const issues: RowIssue[] = [];

      const reference = raw.reference ?? '';
      if (!reference) {
        issues.push(
          issue(
            rowNumber,
            'reference',
            'Every row needs a reference. Rows sharing a reference are treated as the two ' +
              'sides of one transaction, so without one this row has no other side.',
          ),
        );
      }

      const accountCode = raw.accountCode ?? '';
      if (!accountCode) {
        issues.push(issue(rowNumber, 'accountCode', 'Every row needs a category code.'));
      }

      const parsedDate = parseDate(raw.date ?? '', rowNumber, 'date');
      if (parsedDate.issue) issues.push(parsedDate.issue);

      const debit = parseAmount(raw.debit ?? '', rowNumber, 'debit', { allowBlank: true });
      if (debit.issue) issues.push(debit.issue);
      const credit = parseAmount(raw.credit ?? '', rowNumber, 'credit', { allowBlank: true });
      if (credit.issue) issues.push(credit.issue);

      if (!debit.issue && !credit.issue) {
        const debitAmount = debit.amount!;
        const creditAmount = credit.amount!;
        if (debitAmount.isNegative() || creditAmount.isNegative()) {
          issues.push(
            issue(
              rowNumber,
              debitAmount.isNegative() ? 'debit' : 'credit',
              'An amount here cannot be negative. Put it on the other side instead — that is ' +
                'what the other column is for.',
            ),
          );
        } else if (debitAmount.isZero() && creditAmount.isZero()) {
          issues.push(
            issue(
              rowNumber,
              'debit',
              'This row has no amount on either side, so it moves nothing. Take it out of the ' +
                'file.',
            ),
          );
        } else if (debitAmount.greaterThan(0) && creditAmount.greaterThan(0)) {
          issues.push(
            issue(
              rowNumber,
              'debit',
              'This row has an amount on both sides. Each row is one side of a transaction — ' +
                'split it into two rows sharing the same reference.',
            ),
          );
        }
      }

      if (issues.length > 0) return { issues };

      return {
        issues: [],
        row: {
          rowNumber,
          reference,
          date: parsedDate.date!,
          description: (raw.description ?? '') || null,
          accountCode,
          debit: debit.amount!,
          credit: credit.amount!,
          moneyAccountName: (raw.moneyAccountName ?? '') || null,
        },
      };
    },

    async validate(rows, ctx) {
      const issues: RowIssue[] = [];

      const accounts = await ctx.accountRepository.findMany({ includeArchived: true });
      const byCode = new Map(accounts.map((account) => [account.code, account]));
      const moneyAccounts = await ctx.moneyAccountRepository.findMany({ includeArchived: true });
      const moneyByName = new Map(
        moneyAccounts.map((location) => [location.name.trim().toLowerCase(), location]),
      );

      // THE check that matters most (see `period-guard.ts`). Built from every
      // date in the file at once, resolved through the same repository call
      // Trigger 10's own tie-break is documented against.
      const guard = await buildPeriodGuard(
        ctx,
        rows.map((row) => row.date),
      );

      for (const row of rows) {
        const periodIssue = guard.check(row.date, row.rowNumber, 'date');
        if (periodIssue) issues.push(periodIssue);

        const account = byCode.get(row.accountCode);
        if (!account) {
          issues.push(
            issue(
              row.rowNumber,
              'accountCode',
              `There is no category ${row.accountCode} in your books. Import your chart of ` +
                'accounts first, or correct the code.',
            ),
          );
          continue;
        }
        if (account.archivedAt) {
          issues.push(
            issue(
              row.rowNumber,
              'accountCode',
              `${row.accountCode} ${account.name} has been retired, so nothing new can be ` +
                'recorded against it. Use a category still in use, or bring this one back first.',
            ),
          );
        }

        // Keeps INV-10 true, which is why this is an ERROR and not a
        // warning. Cash in the General Ledger and cash in the money
        // locations are the same money counted two ways; a line that hits a
        // bank category without naming the bank leaves the Balance Sheet
        // showing money no money location holds, and a line that names a
        // location while hitting a non-cash category does the reverse.
        // Neither unbalances the ledger, so nothing else would catch it —
        // the Verification Report would simply start failing after the
        // import, with no way back to which file caused it.
        if (isCashAccount(account) && !row.moneyAccountName) {
          issues.push(
            issue(
              row.rowNumber,
              'moneyAccountName',
              `${row.accountCode} ${account.name} is money you hold, so this row has to say ` +
                'WHICH bank, wallet or cash box it moved in or out of. Without it the money ' +
                'appears on your reports and in none of your accounts.',
            ),
          );
        }
        if (!isCashAccount(account) && row.moneyAccountName) {
          issues.push(
            issue(
              row.rowNumber,
              'moneyAccountName',
              `This row names the money location "${row.moneyAccountName}" but records against ` +
                `${row.accountCode} ${account.name}, which is not money you hold. Name a money ` +
                'location only on the row that moves the money.',
            ),
          );
        }
        if (row.moneyAccountName) {
          const location = moneyByName.get(row.moneyAccountName.trim().toLowerCase());
          if (!location) {
            issues.push(
              issue(
                row.rowNumber,
                'moneyAccountName',
                `You have no bank, wallet or cash box called "${row.moneyAccountName}". Add it ` +
                  'first, or correct the spelling — the name has to match exactly.',
              ),
            );
          } else if (location.archivedAt) {
            issues.push(
              issue(
                row.rowNumber,
                'moneyAccountName',
                `"${row.moneyAccountName}" has been retired, so nothing new can move through it.`,
              ),
            );
          }
        }
      }

      // ── Per-transaction rules ──────────────────────────────────────────
      for (const [reference, group] of groupByReference(rows)) {
        const firstRow = group[0]!;

        if (group.length < 2) {
          issues.push(
            issue(
              firstRow.rowNumber,
              'reference',
              `Reference "${reference}" appears on one row only. Every transaction has at least ` +
                'two sides — where the money came from and where it went — so it needs at least ' +
                'two rows sharing this reference.',
            ),
          );
        }

        // One transaction happened on one day. Two dates under one reference
        // is a file where a reference has been reused for two different
        // transactions, and posting it as one entry would date half of it
        // wrongly.
        const dates = new Set(group.map((row) => row.date.getTime()));
        if (dates.size > 1) {
          issues.push(
            issue(
              firstRow.rowNumber,
              'date',
              `The rows for reference "${reference}" are not all dated the same day. One ` +
                'transaction happens on one day — if these are two transactions, give them two ' +
                'references.',
            ),
          );
        }

        const totalDebit = group.reduce((sum, row) => sum.plus(row.debit), new Prisma.Decimal(0));
        const totalCredit = group.reduce((sum, row) => sum.plus(row.credit), new Prisma.Decimal(0));
        if (!totalDebit.equals(totalCredit)) {
          const difference = totalDebit.minus(totalCredit);
          issues.push(
            issue(
              firstRow.rowNumber,
              'reference',
              `The rows for reference "${reference}" do not add up: ${totalDebit.toFixed(2)} on ` +
                `one side against ${totalCredit.toFixed(2)} on the other, a difference of ` +
                `${difference.abs().toFixed(2)}. Every transaction accounts for where the money ` +
                'came from and where it went, and those two are always the same amount.',
            ),
          );
        }
      }

      return issues;
    },

    describe(row): PlannedRow {
      const side = row.debit.greaterThan(0) ? row.debit : row.credit;
      return {
        rowNumber: row.rowNumber,
        action: 'CREATE',
        summary:
          `${row.reference} · ${row.date.toISOString().slice(0, 10)} · ${row.accountCode} ` +
          `${row.debit.greaterThan(0) ? 'in' : 'out'} ${side.toFixed(2)}`,
        values: {
          reference: row.reference,
          date: row.date.toISOString().slice(0, 10),
          description: row.description ?? '',
          accountCode: row.accountCode,
          debit: row.debit.toFixed(2),
          credit: row.credit.toFixed(2),
          moneyAccountName: row.moneyAccountName ?? '',
        },
      };
    },

    async apply(rows, ctx: ImportWriteContext, context: ApplyContext): Promise<ApplyOutcome> {
      const accounts = await ctx.accountRepository.findMany({ includeArchived: true });
      const byCode = new Map(accounts.map((account) => [account.code, account]));
      const moneyAccounts = await ctx.moneyAccountRepository.findMany({ includeArchived: true });
      const moneyByName = new Map(
        moneyAccounts.map((location) => [location.name.trim().toLowerCase(), location]),
      );

      // DATE ORDER, then the order the rows appeared in the file.
      //
      // Not cosmetic. Trigger 3 enforces BR-19 — a money location may never
      // go below zero — and it evaluates the running balance at the moment
      // each line is inserted. A file listing a month's payments before the
      // receipts that funded them is perfectly valid history and would trip
      // that floor purely because of the order the rows happened to be
      // written in. Posting in date order is the order the money actually
      // moved, which is the only order the floor is a statement about.
      const groups = [...groupByReference(rows).entries()].sort(([, a], [, b]) => {
        const byDate = a[0]!.date.getTime() - b[0]!.date.getTime();
        return byDate !== 0 ? byDate : a[0]!.rowNumber - b[0]!.rowNumber;
      });

      const journalEntryIds: string[] = [];
      for (const [reference, group] of groups) {
        const first = group[0]!;
        const description =
          group.find((row) => row.description)?.description ?? `Imported transaction ${reference}`;

        const entry = await posting.postWithinTransaction(ctx, {
          entryType: 'MANUAL_JOURNAL',
          entryDate: first.date,
          createdByFounderId: context.createdByFounderId,
          reason: description,
          // §33's "reversible as a unit", through the mechanism the schema
          // already documents for it: entries produced by one action share a
          // sourceType/sourceId and can be reversed together (TR-TXN-04).
          sourceType: IMPORT_SOURCE_TYPE,
          sourceId: context.importRunId,
          lines: group.map((row) => {
            const account = byCode.get(row.accountCode)!;
            const location = row.moneyAccountName
              ? moneyByName.get(row.moneyAccountName.trim().toLowerCase())
              : undefined;
            return {
              accountId: account.id,
              debit: row.debit.toFixed(2),
              credit: row.credit.toFixed(2),
              ...(location ? { moneyAccountId: location.id } : {}),
            };
          }),
        });
        journalEntryIds.push(entry.id);
      }

      return { createdCount: rows.length, journalEntryIds };
    },
  };
}

export const transactionsHandler = buildTransactionsHandler();
