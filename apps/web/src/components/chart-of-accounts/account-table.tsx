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
import { Button } from '@/components/ui/button.js';
import { useFounders } from '@/query';
import {
  ACCOUNT_TYPE_LABEL,
  EQUITY_SUBTYPE_LABEL,
  accountTypeBadgeVariant,
} from '@/lib/account-type.js';
import { AccountStatusBadge } from './status-badge.js';
import {
  CASH_FLOW_CLASS_LABEL,
  CLASSIFICATION_STATEMENT,
  INCOME_STATEMENT_CLASS_LABEL,
  LIQUIDITY_CLASS_LABEL,
  humaniseRole,
} from './classification.js';

export interface AccountTableProps {
  /** The rows to render — already filtered by the page. */
  accounts: AccountSummaryDto[];
  /**
   * The whole chart, unfiltered, purely so a parent or a contra companion
   * can be named. Either may have been filtered out of `accounts`, and a
   * pairing rendered as a raw id is a pairing the reader cannot check.
   * Passed in rather than fetched here, so this component still holds no
   * query of its own beyond the founder lookup it already had.
   */
  directory?: AccountSummaryDto[];
  /** Omit all three to render the table read-only (§6.4): every row still
   * legible at full contrast, no action column at all. Read-only is not
   * disabled — a Viewer sees the chart, they simply have nothing to press. */
  onEdit?: (account: AccountSummaryDto) => void;
  onArchive?: (account: AccountSummaryDto) => void;
  onUnarchive?: (account: AccountSummaryDto) => void;
}

/** One account's statement placement (FR-14), as the rows a reader can scan.
 * Named classifications only — an account with none says so in words rather
 * than showing three blanks, because a blank in this column reads as a
 * rendering failure rather than as a fact. */
function StatementPlacement({ account }: { account: AccountSummaryDto }) {
  const rows = [
    account.liquidityClass && {
      statement: CLASSIFICATION_STATEMENT.liquidityClass,
      value: LIQUIDITY_CLASS_LABEL[account.liquidityClass],
    },
    account.incomeStatementClass && {
      statement: CLASSIFICATION_STATEMENT.incomeStatementClass,
      value: INCOME_STATEMENT_CLASS_LABEL[account.incomeStatementClass],
    },
    account.cashFlowClass && {
      statement: CLASSIFICATION_STATEMENT.cashFlowClass,
      value: CASH_FLOW_CLASS_LABEL[account.cashFlowClass],
    },
  ].filter(Boolean) as { statement: string; value: string }[];

  if (rows.length === 0) {
    return <span className="text-xs text-muted-foreground">Not classified</span>;
  }
  return (
    <ul className="space-y-0.5 text-xs text-muted-foreground">
      {rows.map((row) => (
        <li key={row.statement}>
          {row.statement}: <span className="text-foreground">{row.value}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The Chart of Accounts, flat.
 *
 * ── What the extra columns are for ─────────────────────────────────────
 *
 * FR-14 makes statement placement a property of the account rather than a
 * rule buried in a report, and this is the only screen where it is visible.
 * FR-13 makes a contra pairing declarable, and a contra account read
 * without its companion is unreadable — Accumulated Depreciation on its own
 * looks like a negative asset rather than the thing that nets against one.
 * Both are shown here rather than only inside the edit form, so a reader
 * scanning the chart can see how it is put together without opening
 * thirty-odd dialogs.
 *
 * ── Nothing here decides what a user may do (F-11) ─────────────────────
 *
 * Retire is offered on every account, including the role-bound ones the
 * backend will refuse. That is deliberate: the service refuses three ways —
 * a semantic role the engine posts to, a balance it states in the refusal,
 * active subaccounts it counts — and only the first is knowable here. A
 * button hidden on the one ground the client can guess would teach the user
 * that a visible Retire always succeeds, which is exactly wrong. The
 * refusal, in the service's own words, is the answer.
 */
export function AccountTable({
  accounts,
  directory,
  onEdit,
  onArchive,
  onUnarchive,
}: AccountTableProps) {
  const navigate = useNavigate();
  const { data: founders } = useFounders();
  const founderById = new Map((founders ?? []).map((f) => [f.id, f]));
  const accountById = new Map((directory ?? accounts).map((a) => [a.id, a]));
  const hasActions = Boolean(onEdit || onArchive || onUnarchive);

  const describe = (id: string | null) => {
    if (!id) return null;
    const found = accountById.get(id);
    return found ? `${found.code} ${found.name}` : null;
  };

  return (
    <Table
      // A-06 (§6.3's Table now carries both as props). The summary is here
      // because the structure genuinely is non-obvious: a row can name a
      // parent it rolls up into and an account it offsets, and neither is a
      // column of its own.
      caption="Every account these books post against, with the section each one lands in on the statements."
      summary="A row sitting under another names its parent, and a contra account names the account it offsets."
      // T-08. Around thirty rows today and only ever more — a chart is the
      // one table in the product that grows and never shrinks.
      stickyHeader
      // R-01: on a phone the code column stays put while the rest scrolls
      // sideways. A row whose code has scrolled away is a row the reader
      // cannot identify.
      frozenFirstColumn
    >
      <TableHeader>
        <TableRow>
          {/* Deliberately NOT `numeric`. An account code is an identifier
              that happens to be digits, not a quantity: right-aligning it
              would rag the left edge the eye scans down, and N-02 is a rule
              about money. It keeps `tabular-nums` for the alignment and
              stays left. */}
          <TableHead>Code</TableHead>
          <TableHead>Name</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>Statement placement</TableHead>
          <TableHead>Founder</TableHead>
          <TableHead>Status</TableHead>
          {hasActions && <TableHead>Actions</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {accounts.map((account) => {
          const founder = account.founderId ? founderById.get(account.founderId) : null;
          const parent = describe(account.parentAccountId);
          const companion = account.isContra ? describe(account.contraOfAccountId) : null;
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
              <TableCell>
                <div>{account.name}</div>
                {parent && <div className="text-xs text-muted-foreground">Under {parent}</div>}
                {account.isContra && (
                  <div className="text-xs text-muted-foreground">
                    {companion ? `Offsets ${companion}` : 'Offsets another account'}
                  </div>
                )}
                {account.systemRole && (
                  <div className="text-xs text-muted-foreground">
                    The engine posts here automatically ({humaniseRole(account.systemRole)})
                  </div>
                )}
              </TableCell>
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
              <TableCell>
                <StatementPlacement account={account} />
              </TableCell>
              <TableCell className="text-muted-foreground">{founder?.name ?? '—'}</TableCell>
              <TableCell>
                <AccountStatusBadge archivedAt={account.archivedAt} />
              </TableCell>
              {hasActions && (
                <TableCell>
                  {/* A-02: each control's accessible name carries the account
                      it acts on, because "Edit" repeated thirty-odd times
                      down a column names nothing. The visible word starts
                      the accessible name, so the two never disagree. */}
                  <div className="flex gap-1.5" onClick={(e) => e.stopPropagation()}>
                    {onEdit && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Edit ${account.name}`}
                        onClick={() => onEdit(account)}
                      >
                        Edit
                      </Button>
                    )}
                    {!account.archivedAt && onArchive && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Retire ${account.name}`}
                        onClick={() => onArchive(account)}
                      >
                        Retire
                      </Button>
                    )}
                    {account.archivedAt && onUnarchive && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Bring back ${account.name}`}
                        onClick={() => onUnarchive(account)}
                      >
                        Bring back
                      </Button>
                    )}
                  </div>
                </TableCell>
              )}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
