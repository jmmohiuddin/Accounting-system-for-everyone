import type { AccountSummaryDto, JournalLineDto } from '@nfos/shared';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { useAccounts, useFounders, useMoneyAccounts } from '@/query';
import { useIsSimpleMode } from '@/components/learning';
import { formatMoney } from '@/lib/format-money.js';

const ZERO = '0.00';

/**
 * The line-by-line view of an entry: every posted line, with each account,
 * Money Location and founder resolved to its name. All figures are the
 * backend's own `debit`/`credit` strings, formatted for display only —
 * nothing here sums, nets, or otherwise computes a balance.
 *
 * ── Why Simple mode gets different columns, not translated ones ──────────
 *
 * "Debit" and "credit" are **Tier 1** terms (§13.3): hard-banned in Simple
 * mode with no exceptions, and V-01b requires them removed from the DOM
 * rather than dimmed. There is also no honest two-word paraphrase of them —
 * "in / out" and "up / down" are each wrong for half the chart of accounts,
 * because a debit raises an expense and lowers a liability. Renaming the
 * columns would therefore trade a banned word for a false one.
 *
 * So Simple mode renders a different table rather than a translated one: one
 * `Change` column saying which way the account moved. That direction is not
 * inferred — `normalBalance` is the API's own property of the account, and a
 * figure on an account's normal side raising it is what "normal balance"
 * means. Where the account cannot be resolved the figure is shown with no
 * claim about direction at all, because a guess here would be a guess about
 * someone's books.
 *
 * Accounting mode keeps the two columns exactly as they were. An accountant
 * reading an entry needs to see which side each figure sat on.
 */
export function JournalLinesTable({ lines }: { lines: JournalLineDto[] }) {
  const { data: accounts } = useAccounts();
  const { data: moneyAccounts } = useMoneyAccounts(true);
  const { data: founders } = useFounders();
  const isSimple = useIsSimpleMode();

  const accountById = new Map((accounts ?? []).map((a) => [a.id, a]));
  const moneyAccountById = new Map((moneyAccounts ?? []).map((a) => [a.id, a]));
  const founderById = new Map((founders ?? []).map((f) => [f.id, f]));

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{isSimple ? 'What it touched' : 'Account'}</TableHead>
          <TableHead>{isSimple ? 'Money location' : 'Money Location'}</TableHead>
          <TableHead>Founder</TableHead>
          {isSimple ? (
            <TableHead className="text-right">Change</TableHead>
          ) : (
            <>
              <TableHead className="text-right">Debit</TableHead>
              <TableHead className="text-right">Credit</TableHead>
            </>
          )}
        </TableRow>
      </TableHeader>
      <TableBody>
        {lines.map((line) => {
          const account = accountById.get(line.accountId);
          const moneyAccount = line.moneyAccountId
            ? moneyAccountById.get(line.moneyAccountId)
            : null;
          const founder = line.founderId ? founderById.get(line.founderId) : null;
          return (
            <TableRow key={line.id}>
              <TableCell>{describeAccount(account, line.accountId, isSimple)}</TableCell>
              <TableCell className="text-muted-foreground">{moneyAccount?.name ?? '—'}</TableCell>
              <TableCell className="text-muted-foreground">{founder?.name ?? '—'}</TableCell>
              {isSimple ? (
                <TableCell className="text-right tabular-nums">
                  {describeChange(line, account)}
                </TableCell>
              ) : (
                <>
                  <TableCell className="text-right tabular-nums">
                    {line.debit !== ZERO ? formatMoney(line.debit) : ''}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {line.credit !== ZERO ? formatMoney(line.credit) : ''}
                  </TableCell>
                </>
              )}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

/** The account's own name, and its code only where a code may be shown
 * (V-01: "account code or number" is Tier 1). */
function describeAccount(
  account: AccountSummaryDto | undefined,
  fallbackId: string,
  isSimple: boolean,
): string {
  if (!account) return fallbackId;
  return isSimple ? account.name : `${account.name} (${account.code})`;
}

/**
 * Which way this line moved its account, in words — never an arrow or a
 * colour alone (A-03, §17). Falls back to the bare figure when the account is
 * unknown, rather than guessing.
 */
function describeChange(line: JournalLineDto, account: AccountSummaryDto | undefined): string {
  const isDebit = line.debit !== ZERO;
  if (!isDebit && line.credit === ZERO) return '';
  const amount = formatMoney(isDebit ? line.debit : line.credit);
  if (!account) return amount;
  const raises = isDebit ? account.normalBalance === 'DEBIT' : account.normalBalance === 'CREDIT';
  return `${raises ? 'Up' : 'Down'} ${amount}`;
}
