import { Link, useNavigate } from 'react-router-dom';
import type { AccountSummaryDto } from '@nfos/shared';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { Badge } from '@/components/ui/badge.js';
import { useFounders } from '@/query';
import {
  ACCOUNT_TYPE_LABEL,
  EQUITY_SUBTYPE_LABEL,
  accountTypeBadgeVariant,
} from '@/lib/account-type.js';
import { AccountStatusBadge } from './status-badge.js';

export function AccountTable({ accounts }: { accounts: AccountSummaryDto[] }) {
  const navigate = useNavigate();
  const { data: founders } = useFounders();
  const founderById = new Map((founders ?? []).map((f) => [f.id, f]));

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Code</TableHead>
          <TableHead>Name</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>Founder</TableHead>
          <TableHead>Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {accounts.map((account) => {
          const founder = account.founderId ? founderById.get(account.founderId) : null;
          return (
            <TableRow
              key={account.id}
              className="cursor-pointer"
              onClick={() => navigate(`/chart-of-accounts/${account.code}`)}
            >
              <TableCell className="font-mono text-xs tabular-nums">
                <Link
                  to={`/chart-of-accounts/${account.code}`}
                  className="rounded-sm underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  {account.code}
                </Link>
              </TableCell>
              <TableCell>{account.name}</TableCell>
              <TableCell>
                <div className="flex items-center gap-1.5">
                  <Badge variant={accountTypeBadgeVariant(account.type)}>
                    {ACCOUNT_TYPE_LABEL[account.type]}
                  </Badge>
                  {account.equitySubtype && (
                    <span className="text-xs text-muted-foreground">
                      {EQUITY_SUBTYPE_LABEL[account.equitySubtype]}
                    </span>
                  )}
                </div>
              </TableCell>
              <TableCell className="text-muted-foreground">{founder?.name ?? '—'}</TableCell>
              <TableCell>
                <AccountStatusBadge archivedAt={account.archivedAt} />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
