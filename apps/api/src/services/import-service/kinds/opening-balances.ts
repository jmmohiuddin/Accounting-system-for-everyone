import { Prisma, type Account } from '@prisma/client';
import { accountResolver } from '../../account-resolver/account-resolver.service.js';
import type { AccountResolver } from '../../account-resolver/types.js';
import { journalPostingService } from '../../journal-posting/journal-posting.service.js';
import type { JournalPostingService } from '../../journal-posting/types.js';
import { openingBalanceService } from '../../opening-balance-service/opening-balance.service.js';
import type { OpeningBalanceService } from '../../opening-balance-service/types.js';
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
 * Opening balances (FR-200, FR-06, AC-189).
 *
 * A business migrating into this system does not start at zero. This is the
 * file version of the opening-balance wizard: one row per balance, one
 * balanced entry out the other end.
 *
 * ── The whole file is ONE journal entry ────────────────────────────────
 *
 * Not one per row. An opening position is a single fact about a single
 * date — the business owned this and owed that at the end of that day — and
 * splitting it across many entries would produce a ledger where no single
 * entry balances and the position can only be seen by adding them up.
 *
 * It also settles the atomicity question for this kind by construction: one
 * entry either lands or does not.
 *
 * ── The suspense rule is NOT re-implemented here ───────────────────────
 *
 * FR-06 / AC-189 allow a migrating business's own prior books not to
 * balance, and put the difference into a clearly named suspense account
 * rather than refusing the migration. That arithmetic — which side is
 * short, by how much — lives in `OpeningBalanceService.preview`, which is
 * pure and synchronous, and is CALLED here rather than copied. Two answers
 * to "how much goes to suspense" would eventually differ, and the
 * difference would sit unexplained in an equity account.
 *
 * `preview` throws on the four row-level faults it knows (negative, both
 * sides, zero, no lines). This handler reports all four as per-row issues
 * first, so the user gets them per row with a row number instead of one
 * throw naming a line index. The `preview` call then runs on rows that have
 * already passed those checks — which makes it a second, independent
 * statement of the same four rules rather than dead code: if this handler's
 * copy of them ever drifted, `preview` would throw and the import would
 * fail loudly instead of writing something the wizard would have refused.
 */

export interface OpeningBalanceRow {
  rowNumber: number;
  asOfDate: Date;
  accountCode: string;
  debit: Prisma.Decimal;
  credit: Prisma.Decimal;
  moneyAccountName: string | null;
}

const CASH_ROLES = new Set(['CASH', 'BANK', 'MOBILE_WALLET']);

function isCashAccount(account: Account): boolean {
  return account.systemRole !== null && CASH_ROLES.has(account.systemRole);
}

export function buildOpeningBalancesHandler(
  deps: {
    posting?: JournalPostingService;
    resolver?: AccountResolver;
    openingBalances?: OpeningBalanceService;
  } = {},
): ImportKindHandler<OpeningBalanceRow> {
  const posting = deps.posting ?? journalPostingService;
  const resolver = deps.resolver ?? accountResolver;
  const openingBalances = deps.openingBalances ?? openingBalanceService;

  return {
    kind: 'OPENING_BALANCES',
    description:
      'One row per balance the business already had. Every row carries the same date — the day ' +
      'before you started keeping books here — and the whole file becomes one opening entry.',
    columns: [
      {
        field: 'asOfDate',
        label: 'As at',
        required: true,
        aliases: ['date', 'as of', 'as of date', 'balance date', 'opening date'],
      },
      {
        field: 'accountCode',
        label: 'Category code',
        required: true,
        aliases: ['account', 'account code', 'account number', 'gl code', 'code', 'acct'],
      },
      {
        field: 'debit',
        label: 'Debit',
        required: false,
        aliases: ['dr', 'debit balance', 'debit amount'],
      },
      {
        field: 'credit',
        label: 'Credit',
        required: false,
        aliases: ['cr', 'credit balance', 'credit amount'],
      },
      {
        field: 'moneyAccountName',
        label: 'Money location',
        required: false,
        aliases: ['money account', 'bank', 'bank account', 'wallet', 'cash box'],
      },
    ],

    parseRow(raw, rowNumber) {
      const issues: RowIssue[] = [];

      const parsedDate = parseDate(raw.asOfDate ?? '', rowNumber, 'asOfDate');
      if (parsedDate.issue) issues.push(parsedDate.issue);

      const accountCode = raw.accountCode ?? '';
      if (!accountCode) {
        issues.push(issue(rowNumber, 'accountCode', 'Every row needs a category code.'));
      }

      const debit = parseAmount(raw.debit ?? '', rowNumber, 'debit', { allowBlank: true });
      if (debit.issue) issues.push(debit.issue);
      const credit = parseAmount(raw.credit ?? '', rowNumber, 'credit', { allowBlank: true });
      if (credit.issue) issues.push(credit.issue);

      // The same four rules `OpeningBalanceService.preview` states, reported
      // per row here so the user gets a row number rather than a line index.
      if (!debit.issue && !credit.issue) {
        const debitAmount = debit.amount!;
        const creditAmount = credit.amount!;
        if (debitAmount.isNegative() || creditAmount.isNegative()) {
          issues.push(
            issue(
              rowNumber,
              debitAmount.isNegative() ? 'debit' : 'credit',
              'An opening balance cannot be negative. Put the amount in the other column ' +
                'instead — that is what it means.',
            ),
          );
        } else if (debitAmount.greaterThan(0) && creditAmount.greaterThan(0)) {
          issues.push(
            issue(rowNumber, 'debit', 'Give an opening balance in one column only, not both.'),
          );
        } else if (debitAmount.isZero() && creditAmount.isZero()) {
          issues.push(
            issue(
              rowNumber,
              'debit',
              'An opening balance of nothing adds nothing — leave this row out of the file.',
            ),
          );
        }
      }

      if (issues.length > 0) return { issues };

      return {
        issues: [],
        row: {
          rowNumber,
          asOfDate: parsedDate.date!,
          accountCode,
          debit: debit.amount!,
          credit: credit.amount!,
          moneyAccountName: (raw.moneyAccountName ?? '') || null,
        },
      };
    },

    async validate(rows, ctx) {
      const issues: RowIssue[] = [];
      if (rows.length === 0) return issues;

      const accounts = await ctx.accountRepository.findMany({ includeArchived: true });
      const byCode = new Map(accounts.map((account) => [account.code, account]));
      const moneyAccounts = await ctx.moneyAccountRepository.findMany({ includeArchived: true });
      const moneyByName = new Map(
        moneyAccounts.map((location) => [location.name.trim().toLowerCase(), location]),
      );

      const guard = await buildPeriodGuard(
        ctx,
        rows.map((row) => row.asOfDate),
      );
      const seenCode = new Map<string, number>();

      for (const row of rows) {
        const periodIssue = guard.check(row.asOfDate, row.rowNumber, 'asOfDate');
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
              `${row.accountCode} ${account.name} has been retired, so it cannot carry an ` +
                'opening balance.',
            ),
          );
        }

        // One opening balance per category. Two rows for one category is a
        // file where the same balance has been entered twice, and adding
        // them would overstate it silently.
        const firstSeenAt = seenCode.get(row.accountCode);
        if (firstSeenAt !== undefined) {
          issues.push(
            issue(
              row.rowNumber,
              'accountCode',
              `${row.accountCode} already has an opening balance on row ${firstSeenAt} of this ` +
                'file. Add the two together into one row if both are real.',
            ),
          );
        } else {
          seenCode.set(row.accountCode, row.rowNumber);
        }

        // The same INV-10 pairing the transactions import enforces: an
        // opening bank balance that names no bank leaves the money location
        // reading zero while the Balance Sheet says otherwise, which is
        // exactly what `OpeningBalanceLineInput.moneyAccountId`'s own
        // comment warns about.
        if (isCashAccount(account) && !row.moneyAccountName) {
          issues.push(
            issue(
              row.rowNumber,
              'moneyAccountName',
              `${row.accountCode} ${account.name} is money you hold, so this row has to say ` +
                'which bank, wallet or cash box holds it. Without that the location reads zero ' +
                'while your reports say otherwise.',
            ),
          );
        }
        if (!isCashAccount(account) && row.moneyAccountName) {
          issues.push(
            issue(
              row.rowNumber,
              'moneyAccountName',
              `This row names "${row.moneyAccountName}" but records against ${row.accountCode} ` +
                `${account.name}, which is not money you hold.`,
            ),
          );
        }
        if (row.moneyAccountName && !moneyByName.has(row.moneyAccountName.trim().toLowerCase())) {
          issues.push(
            issue(
              row.rowNumber,
              'moneyAccountName',
              `You have no bank, wallet or cash box called "${row.moneyAccountName}". Add it ` +
                'first, or correct the spelling.',
            ),
          );
        }
      }

      // One date for the whole file — the position is a single fact about a
      // single day.
      const dates = new Set(rows.map((row) => row.asOfDate.getTime()));
      if (dates.size > 1) {
        issues.push(
          issue(
            rows[0]!.rowNumber,
            'asOfDate',
            'The rows in this file carry more than one date. Opening balances are the position ' +
              'on ONE day — the day before you started keeping books here — so every row must ' +
              'carry that same date.',
          ),
        );
      }

      // FR-06 / AC-189: not balancing is allowed and is NOT an error. It is
      // reported so the user sees it before committing, because the
      // difference lands in a suspense account they will have to resolve.
      const preview = openingBalances.preview(
        rows.map((row) => ({
          accountId: row.accountCode,
          debit: row.debit.toFixed(2),
          credit: row.credit.toFixed(2),
        })),
      );
      if (preview.suspense) {
        issues.push(
          issue(
            rows[0]!.rowNumber,
            null,
            `These balances are ${preview.suspense.amount} out. The difference will be parked ` +
              'in Opening Balance Suspense so your books balance from day one, and it will sit ' +
              'there, visible, until you find what it belongs to. Your first Balance Sheet is ' +
              'not trustworthy until you do.',
            'WARNING',
          ),
        );
      }

      // A second opening entry doubles every balance in it, and nothing
      // downstream would flag that — the ledger balances either way. Reported
      // rather than refused, because a migration genuinely can arrive in two
      // files (one for the bank, one for what customers owe), and the user is
      // the only one who knows which this is.
      const existing = await ctx.journalRepository.findMany(
        { entryType: 'OPENING_BALANCE' },
        { limit: 1 },
      );
      if (existing.entries.length > 0) {
        issues.push(
          issue(
            rows[0]!.rowNumber,
            null,
            'Your books already carry opening balances. Importing these as well ADDS to what is ' +
              'there rather than replacing it, so if this file is a second copy of the same ' +
              'figures every balance in it will end up doubled.',
            'WARNING',
          ),
        );
      }

      return issues;
    },

    describe(row): PlannedRow {
      const side = row.debit.greaterThan(0) ? 'held' : 'owed';
      const amount = row.debit.greaterThan(0) ? row.debit : row.credit;
      return {
        rowNumber: row.rowNumber,
        action: 'CREATE',
        summary: `${row.accountCode} — ${amount.toFixed(2)} ${side} at ${row.asOfDate.toISOString().slice(0, 10)}`,
        values: {
          asOfDate: row.asOfDate.toISOString().slice(0, 10),
          accountCode: row.accountCode,
          debit: row.debit.toFixed(2),
          credit: row.credit.toFixed(2),
          moneyAccountName: row.moneyAccountName ?? '',
        },
      };
    },

    async apply(rows, ctx, context: ApplyContext): Promise<ApplyOutcome> {
      const accounts = await ctx.accountRepository.findMany({ includeArchived: true });
      const byCode = new Map(accounts.map((account) => [account.code, account]));
      const moneyAccounts = await ctx.moneyAccountRepository.findMany({ includeArchived: true });
      const moneyByName = new Map(
        moneyAccounts.map((location) => [location.name.trim().toLowerCase(), location]),
      );

      const lines = rows.map((row) => {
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
      });

      // The suspense figure, from the one place that owns it.
      const preview = openingBalances.preview(
        rows.map((row) => ({
          accountId: row.accountCode,
          debit: row.debit.toFixed(2),
          credit: row.credit.toFixed(2),
        })),
      );
      if (preview.suspense) {
        const suspense = await resolver.resolve('OPENING_BALANCE_SUSPENSE');
        lines.push({
          accountId: suspense.id,
          debit: preview.suspense.side === 'DEBIT' ? preview.suspense.amount : '0',
          credit: preview.suspense.side === 'CREDIT' ? preview.suspense.amount : '0',
        });
      }

      const entry = await posting.postWithinTransaction(ctx, {
        entryType: 'OPENING_BALANCE',
        entryDate: rows[0]!.asOfDate,
        createdByFounderId: context.createdByFounderId,
        reason: 'Opening balances brought forward from the business’s previous records',
        sourceType: IMPORT_SOURCE_TYPE,
        sourceId: context.importRunId,
        lines,
      });

      return { createdCount: rows.length, journalEntryIds: [entry.id] };
    },
  };
}

export const openingBalancesHandler = buildOpeningBalancesHandler();
