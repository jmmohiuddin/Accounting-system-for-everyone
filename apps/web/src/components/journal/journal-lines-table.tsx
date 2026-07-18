import type { JournalLineDto } from '@nfos/shared';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { useAccounts, useFounders, useMoneyAccounts } from '@/query';
import { formatMoney } from '@/lib/format-money.js';

const ZERO = '0.00';

/**
 * The accountant-facing view of an entry: every debit/credit line, each
 * account/Money Location/founder resolved to its name. All figures are the
 * backend's own `debit`/`credit` strings, formatted for display only —
 * nothing here sums, nets, or otherwise computes a balance.
 */
export function JournalLinesTable({ lines }: { lines: JournalLineDto[] }) {
  const { data: accounts } = useAccounts();
  const { data: moneyAccounts } = useMoneyAccounts(true);
  const { data: founders } = useFounders();

  const accountById = new Map((accounts ?? []).map((a) => [a.id, a]));
  const moneyAccountById = new Map((moneyAccounts ?? []).map((a) => [a.id, a]));
  const founderById = new Map((founders ?? []).map((f) => [f.id, f]));

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Account</TableHead>
          <TableHead>Money Location</TableHead>
          <TableHead>Founder</TableHead>
          <TableHead className="text-right">Debit</TableHead>
          <TableHead className="text-right">Credit</TableHead>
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
              <TableCell>
                {account ? `${account.name} (${account.code})` : line.accountId}
              </TableCell>
              <TableCell className="text-muted-foreground">{moneyAccount?.name ?? '—'}</TableCell>
              <TableCell className="text-muted-foreground">{founder?.name ?? '—'}</TableCell>
              <TableCell className="text-right tabular-nums">
                {line.debit !== ZERO ? formatMoney(line.debit) : ''}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {line.credit !== ZERO ? formatMoney(line.credit) : ''}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
