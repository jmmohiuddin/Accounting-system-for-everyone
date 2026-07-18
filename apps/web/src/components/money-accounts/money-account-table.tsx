import { Link, useNavigate } from 'react-router-dom';
import type { MoneyAccountDto } from '@nfos/shared';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { formatMoney } from '@/lib/format-money.js';
import { MONEY_ACCOUNT_TYPE_ICON, MONEY_ACCOUNT_TYPE_LABEL } from '@/lib/money-account-type.js';
import { MoneyAccountStatusBadge } from './status-badge.js';

export function MoneyAccountTable({ accounts }: { accounts: MoneyAccountDto[] }) {
  const navigate = useNavigate();

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Balance</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {accounts.map((account) => {
          const Icon = MONEY_ACCOUNT_TYPE_ICON[account.type];
          return (
            <TableRow
              key={account.id}
              className="cursor-pointer"
              onClick={() => navigate(`/money-accounts/${account.id}`)}
            >
              <TableCell>
                <Link
                  to={`/money-accounts/${account.id}`}
                  className="flex items-center gap-2 rounded-sm underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  <Icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  {account.name}
                </Link>
              </TableCell>
              <TableCell className="text-muted-foreground">
                {MONEY_ACCOUNT_TYPE_LABEL[account.type]}
              </TableCell>
              <TableCell>
                <MoneyAccountStatusBadge archivedAt={account.archivedAt} />
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatMoney(account.balance)}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
