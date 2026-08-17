import { useMoneyAccounts } from '@/query';
import { Select } from '@/components/ui/select.js';

export interface MoneyAccountSelectProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  /** Excludes one account by id — used by Transfer's "to" field so a
   * founder can't pick the same Money Location as the "from" field. */
  excludeId?: string;
  placeholder?: string;
  /** True for filter usage: the placeholder is a real, selectable "no
   * filter" option rather than a disabled prompt (posting forms want the
   * opposite — a form field must not silently submit empty). */
  allowEmpty?: boolean;
  /** A-11 — set by `FormField` so an error message is programmatically
   * associated with this control, not merely adjacent to it. */
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
}

export function MoneyAccountSelect({
  id,
  value,
  onChange,
  required,
  excludeId,
  placeholder = 'Select a Money Location…',
  allowEmpty = false,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
}: MoneyAccountSelectProps) {
  const { data, isLoading } = useMoneyAccounts(false);
  const options = (data ?? []).filter((account) => account.id !== excludeId);

  return (
    <Select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      required={required}
      disabled={isLoading}
      aria-describedby={describedBy}
      aria-invalid={invalid}
    >
      <option value="" disabled={!allowEmpty}>
        {isLoading ? 'Loading…' : placeholder}
      </option>
      {options.map((account) => (
        <option key={account.id} value={account.id}>
          {account.name}
        </option>
      ))}
    </Select>
  );
}
