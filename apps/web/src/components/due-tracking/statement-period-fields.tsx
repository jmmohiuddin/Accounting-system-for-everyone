import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';

/**
 * The period a statement of account covers.
 *
 * Stated as two dates rather than a preset picker because the question a
 * statement answers is almost always someone else's: "send me everything
 * since March". F-07 — both default sensibly and neither is ambiguous about
 * its format, because both are native date inputs.
 *
 * The period is not decoration. A statement's opening balance is everything
 * that happened before `from`, so moving `from` changes the first figure on
 * the document, not merely how many rows it has. The hint says so.
 */
export interface StatementPeriodFieldsProps {
  idPrefix: string;
  from: string;
  to: string;
  onChange: (period: { from: string; to: string }) => void;
}

export function StatementPeriodFields({
  idPrefix,
  from,
  to,
  onChange,
}: StatementPeriodFieldsProps) {
  const hintId = `${idPrefix}-period-hint`;

  return (
    <div className="space-y-1.5 print:hidden">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-from`}>From</Label>
          <Input
            id={`${idPrefix}-from`}
            type="date"
            value={from}
            onChange={(event) => onChange({ from: event.target.value, to })}
            aria-describedby={hintId}
            className="max-w-56"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-to`}>To</Label>
          <Input
            id={`${idPrefix}-to`}
            type="date"
            value={to}
            onChange={(event) => onChange({ from, to: event.target.value })}
            aria-describedby={hintId}
            className="max-w-56"
          />
        </div>
      </div>
      <p id={hintId} className="text-xs text-muted-foreground">
        Everything before the From date is rolled into the opening balance, so moving it changes the
        first figure on the statement as well as how many lines there are.
      </p>
    </div>
  );
}
