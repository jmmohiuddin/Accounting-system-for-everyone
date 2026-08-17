import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';

/**
 * The as-of date an aging report is measured from.
 *
 * ── Why this is a control and not a caption ─────────────────────────────
 *
 * Aging as of today and aging as of 30 September are different questions
 * with different answers, and a report that silently means "today" answers
 * the wrong one without ever saying which. An invoice due on 20 September
 * is CURRENT on the 19th, 1-30 on the 25th, and 31-60 by November — the
 * same invoice, three answers, and the only thing separating them is the
 * date the reader had in mind.
 *
 * So the date is always visible, always editable, and always stated back on
 * the report itself. F-07: it defaults to today, and it is never ambiguous
 * about its format because it is a native date input. F-01: it has a real
 * visible label, never a placeholder standing in for one. F-03: the hint
 * sits below the field and says what changing the date does, not what a
 * date is.
 */
export interface AsOfDateFieldProps {
  id: string;
  /** YYYY-MM-DD. */
  value: string;
  onChange: (next: string) => void;
  /** Overridable so AR can say "owed to you" and AP "you owe". */
  hint?: string;
  label?: string;
}

export function AsOfDateField({
  id,
  value,
  onChange,
  label = 'How late as of',
  hint = 'Change this to see how late things were on an earlier date.',
}: AsOfDateFieldProps) {
  const hintId = `${id}-hint`;

  return (
    <div className="space-y-1.5 print:hidden">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="date"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-describedby={hintId}
        className="max-w-56"
      />
      <p id={hintId} className="text-xs text-muted-foreground">
        {hint}
      </p>
    </div>
  );
}
