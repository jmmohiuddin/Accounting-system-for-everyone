import { useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import type {
  ReconciliationMatchDto,
  StatementLineDto,
  UnknownClassificationDto,
} from '@nfos/shared';
import {
  useAcceptCorrection,
  useClassifyUnknown,
  useConfirmAmbiguousMatch,
  useInvestigateAnomaly,
  useReconciliationWorkspace,
  useResolveDuplicate,
  useCompleteReconciliation,
} from '@/query';
import { ApiError } from '@/api';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Card, CardContent } from '@/components/ui/card.js';
import { Button } from '@/components/ui/button.js';
import { Badge } from '@/components/ui/badge.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Select } from '@/components/ui/select.js';
import { Alert, AlertDescription } from '@/components/ui/alert.js';
import { AccountSelect } from '@/components/journal/account-select.js';
import { FounderSelect } from '@/components/journal/founder-select.js';
import { MoneyAccountSelect } from '@/components/journal/money-account-select.js';
import { formatMoney } from '@/lib/format-money.js';

const PENDING_TYPES = new Set([
  'AMBIGUOUS',
  'DUPLICATE_CANDIDATE',
  'WRONG_AMOUNT',
  'WRONG_DATE',
  'UNKNOWN',
  'STATEMENT_ANOMALY',
]);

function WorkspaceSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading reconciliation workspace">
      {Array.from({ length: 6 }).map((_, i) => (
        <Skeleton key={i} className="h-16 w-full" />
      ))}
    </div>
  );
}

/**
 * The matching workspace (Architecture §12.1): every statement line's
 * match/candidate rows, grouped by the situation the engine found
 * (§12.2), with exactly the resolution action each situation allows —
 * never a generic "edit" affordance, since every action here is one of
 * the founder-approved 2026-07-21 decisions, not a freeform edit of
 * reconciliation state.
 */
export function ReconciliationWorkspacePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { data: workspace, isLoading, isError, error } = useReconciliationWorkspace(id);
  const completeMutation = useCompleteReconciliation();

  const statementLinesById = new Map<string, StatementLineDto>(
    (workspace?.statementLines ?? []).map((line) => [line.id, line]),
  );

  const pendingCount = (workspace?.matches ?? []).filter((m) => m.resolution === 'PENDING').length;

  function handleComplete() {
    if (!id) return;
    completeMutation.mutate(id, {
      onSuccess: () => navigate(`/reconciliation/${id}/report`),
    });
  }

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Matching Workspace</h1>
          {workspace && (
            <p className="mt-1 text-sm text-muted-foreground">
              {workspace.statementImport.fileName} —{' '}
              {workspace.statementImport.periodStart.slice(0, 10)} to{' '}
              {workspace.statementImport.periodEnd.slice(0, 10)}
            </p>
          )}
        </div>
        {workspace?.statementImport.status === 'COMPLETED' ? (
          <Button asChild>
            <Link to={`/reconciliation/${id}/report`}>View report</Link>
          </Button>
        ) : (
          <Button
            onClick={handleComplete}
            disabled={pendingCount > 0 || completeMutation.isPending}
          >
            {completeMutation.isPending
              ? 'Completing…'
              : `Complete reconciliation${pendingCount > 0 ? ` (${pendingCount} left)` : ''}`}
          </Button>
        )}
      </div>

      {completeMutation.isError && (
        <Alert variant="destructive">
          <AlertDescription>
            {completeMutation.error instanceof ApiError
              ? completeMutation.error.message
              : 'Could not complete this reconciliation.'}
          </AlertDescription>
        </Alert>
      )}

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<WorkspaceSkeleton />}
      >
        {workspace && (
          <div className="space-y-6">
            <MatchGroups
              matches={workspace.matches}
              statementLinesById={statementLinesById}
              statementImportId={id!}
            />
          </div>
        )}
      </QueryBoundary>
    </div>
  );
}

function MatchGroups({
  matches,
  statementLinesById,
  statementImportId,
}: {
  matches: ReconciliationMatchDto[];
  statementLinesById: Map<string, StatementLineDto>;
  statementImportId: string;
}) {
  const groups: Record<string, ReconciliationMatchDto[]> = {};
  for (const match of matches) {
    const key = match.statementLineId
      ? `${match.matchType}:${match.statementLineId}`
      : `${match.matchType}:${match.journalLineId}`;
    (groups[key] ??= []).push(match);
  }

  const pending = Object.values(groups).filter((g) => g.some((m) => m.resolution === 'PENDING'));
  const resolved = Object.values(groups).filter((g) => g.every((m) => m.resolution !== 'PENDING'));

  return (
    <div className="space-y-6">
      {pending.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-foreground">
            Needs your review ({pending.length})
          </h2>
          {pending.map((group) => (
            <MatchGroupCard
              key={group[0]!.id}
              group={group}
              statementLinesById={statementLinesById}
              statementImportId={statementImportId}
            />
          ))}
        </section>
      )}
      {resolved.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-muted-foreground">
            Resolved ({resolved.length})
          </h2>
          {resolved.map((group) => (
            <MatchGroupCard
              key={group[0]!.id}
              group={group}
              statementLinesById={statementLinesById}
              statementImportId={statementImportId}
              readOnly
            />
          ))}
        </section>
      )}
    </div>
  );
}

function matchTypeLabel(matchType: string): string {
  switch (matchType) {
    case 'MATCHED':
      return 'Matched';
    case 'AMBIGUOUS':
      return 'Ambiguous match';
    case 'DUPLICATE_CANDIDATE':
      return 'Possible duplicate';
    case 'STATEMENT_ANOMALY':
      return 'Statement anomaly';
    case 'WRONG_AMOUNT':
      return 'Wrong amount';
    case 'WRONG_DATE':
      return 'Wrong date';
    case 'UNKNOWN':
      return 'Unknown transaction';
    case 'OUTSTANDING':
      return 'Outstanding (carried forward)';
    default:
      return matchType;
  }
}

function MatchGroupCard({
  group,
  statementLinesById,
  statementImportId,
  readOnly,
}: {
  group: ReconciliationMatchDto[];
  statementLinesById: Map<string, StatementLineDto>;
  statementImportId: string;
  readOnly?: boolean;
}) {
  const first = group[0]!;
  const statementLine = first.statementLineId
    ? statementLinesById.get(first.statementLineId)
    : undefined;

  return (
    <Card>
      <CardContent className="space-y-3 pt-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <Badge
              variant={PENDING_TYPES.has(first.matchType) && !readOnly ? 'warning' : 'secondary'}
            >
              {matchTypeLabel(first.matchType)}
            </Badge>
            {statementLine && (
              <p className="mt-1 text-sm text-foreground">
                {statementLine.date.slice(0, 10)} — {statementLine.description} —{' '}
                <span className="tabular-nums font-medium">
                  {formatMoney(statementLine.amount)}
                </span>
              </p>
            )}
            {!statementLine && (
              <p className="mt-1 text-sm text-muted-foreground">
                Ledger entry with no matching statement line
              </p>
            )}
          </div>
          {!readOnly && <MatchGroupActions group={group} statementImportId={statementImportId} />}
        </div>
        {group.some((m) => m.notes) && (
          <p className="text-sm text-muted-foreground">
            Notes: {group.find((m) => m.notes)?.notes}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function MatchGroupActions({
  group,
  statementImportId,
}: {
  group: ReconciliationMatchDto[];
  statementImportId: string;
}) {
  const matchType = group[0]!.matchType;
  const confirmMutation = useConfirmAmbiguousMatch(statementImportId);
  const resolveDuplicateMutation = useResolveDuplicate(statementImportId);
  const investigateMutation = useInvestigateAnomaly(statementImportId);
  const acceptCorrectionMutation = useAcceptCorrection(statementImportId);
  const classifyMutation = useClassifyUnknown(statementImportId);
  const [notes, setNotes] = useState('');
  const [showInvestigate, setShowInvestigate] = useState(false);
  const [showClassify, setShowClassify] = useState(false);

  if (matchType === 'AMBIGUOUS') {
    return (
      <div className="flex flex-wrap gap-2">
        {group.map((candidate, index) => (
          <Button
            key={candidate.id}
            size="sm"
            variant="outline"
            disabled={confirmMutation.isPending}
            onClick={() => confirmMutation.mutate(candidate.id)}
          >
            Confirm option {index + 1}
          </Button>
        ))}
      </div>
    );
  }

  if (matchType === 'DUPLICATE_CANDIDATE') {
    return (
      <div className="flex flex-col gap-1.5">
        <p className="text-xs text-muted-foreground">
          Pick the one that's the duplicate — it will be reversed.
        </p>
        <div className="flex flex-wrap gap-2">
          {group.map((candidate, index) => (
            <Button
              key={candidate.id}
              size="sm"
              variant="destructive"
              disabled={resolveDuplicateMutation.isPending}
              onClick={() => resolveDuplicateMutation.mutate(candidate.id)}
            >
              Mark option {index + 1} as duplicate
            </Button>
          ))}
        </div>
      </div>
    );
  }

  if (matchType === 'STATEMENT_ANOMALY') {
    if (!showInvestigate) {
      return (
        <Button size="sm" variant="outline" onClick={() => setShowInvestigate(true)}>
          Investigate
        </Button>
      );
    }
    return (
      <div className="flex w-full flex-col gap-2 sm:w-72">
        <Label htmlFor={`notes-${group[0]!.id}`} className="sr-only">
          Investigation notes
        </Label>
        <Input
          id={`notes-${group[0]!.id}`}
          placeholder="What did you find? (required)"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
        <Button
          size="sm"
          disabled={!notes.trim() || investigateMutation.isPending}
          onClick={() => investigateMutation.mutate({ matchId: group[0]!.id, notes })}
        >
          Record finding
        </Button>
        <p className="text-xs text-muted-foreground">
          This only saves your note — no ledger entry is created.
        </p>
      </div>
    );
  }

  if (matchType === 'WRONG_AMOUNT' || matchType === 'WRONG_DATE') {
    return (
      <Button
        size="sm"
        disabled={acceptCorrectionMutation.isPending}
        onClick={() => acceptCorrectionMutation.mutate(group[0]!.id)}
      >
        Reverse and post corrected replacement
      </Button>
    );
  }

  if (matchType === 'UNKNOWN') {
    if (!showClassify) {
      return (
        <Button size="sm" onClick={() => setShowClassify(true)}>
          Classify
        </Button>
      );
    }
    return (
      <ClassifyUnknownForm
        matchId={group[0]!.id}
        onSubmit={(classification) =>
          classifyMutation.mutate(
            { matchId: group[0]!.id, classification },
            { onSuccess: () => setShowClassify(false) },
          )
        }
        isPending={classifyMutation.isPending}
      />
    );
  }

  return null;
}

function ClassifyUnknownForm({
  onSubmit,
  isPending,
}: {
  matchId: string;
  onSubmit: (classification: UnknownClassificationDto) => void;
  isPending: boolean;
}) {
  const [transactionType, setTransactionType] =
    useState<UnknownClassificationDto['transactionType']>('EXPENSE');
  const [categoryAccountCode, setCategoryAccountCode] = useState('');
  const [description, setDescription] = useState('');
  const [founderId, setFounderId] = useState('');
  const [otherMoneyAccountId, setOtherMoneyAccountId] = useState('');

  function buildClassification(): UnknownClassificationDto | null {
    switch (transactionType) {
      case 'EXPENSE':
      case 'INCOME':
        return categoryAccountCode && description
          ? { transactionType, categoryAccountCode, description }
          : null;
      case 'CAPITAL_CONTRIBUTION':
      case 'CAPITAL_RETURN':
      case 'PROFIT_WITHDRAWAL':
        return founderId ? { transactionType, founderId } : null;
      case 'TRANSFER':
        return otherMoneyAccountId && description
          ? { transactionType, otherMoneyAccountId, description }
          : null;
    }
  }

  const classification = buildClassification();

  return (
    <div className="flex w-full flex-col gap-2 sm:w-72">
      <Select value={transactionType} onChange={(e) => setTransactionType(e.target.value as never)}>
        <option value="EXPENSE">Expense</option>
        <option value="INCOME">Income</option>
        <option value="CAPITAL_CONTRIBUTION">Capital Contribution</option>
        <option value="CAPITAL_RETURN">Capital Return</option>
        <option value="PROFIT_WITHDRAWAL">Profit Withdrawal</option>
        <option value="TRANSFER">Transfer (to another Money Location)</option>
      </Select>

      {(transactionType === 'EXPENSE' || transactionType === 'INCOME') && (
        <>
          <AccountSelect
            id="classify-category"
            type={transactionType === 'EXPENSE' ? 'EXPENSE' : 'REVENUE'}
            value={categoryAccountCode}
            onChange={setCategoryAccountCode}
          />
          <Input
            placeholder="Description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </>
      )}

      {(transactionType === 'CAPITAL_CONTRIBUTION' ||
        transactionType === 'CAPITAL_RETURN' ||
        transactionType === 'PROFIT_WITHDRAWAL') && (
        <FounderSelect id="classify-founder" value={founderId} onChange={setFounderId} />
      )}

      {transactionType === 'TRANSFER' && (
        <>
          <MoneyAccountSelect
            id="classify-other-account"
            value={otherMoneyAccountId}
            onChange={setOtherMoneyAccountId}
          />
          <Input
            placeholder="Description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </>
      )}

      <Button
        size="sm"
        disabled={!classification || isPending}
        onClick={() => classification && onSubmit(classification)}
      >
        {isPending ? 'Posting…' : 'Post this transaction'}
      </Button>
    </div>
  );
}
