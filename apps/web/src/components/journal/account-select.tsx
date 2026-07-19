import type { AccountType } from '@nfos/shared';
import { useAccounts } from '@/query';
import { Select } from '@/components/ui/select.js';

export interface AccountSelectProps {
  id: string;
  /** Omit to list every type (a Journal filter's "any account" picker);
   * posting forms always pass a fixed type (only EXPENSE accounts for a
   * category picker, etc). */
  type?: AccountType;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  placeholder?: string;
  /** Posting forms key on `code` (matches `categoryAccountCode`/
   * `revenueAccountCode`); a Journal filter keys on `id` (matches
   * `JournalListFilters.accountId`). Defaults to `code` for every
   * existing posting-form call site. */
  valueField?: 'code' | 'id';
  /** True for filter usage: the placeholder is a real, selectable "no
   * filter" option rather than a disabled prompt. */
  allowEmpty?: boolean;
}

/** Chart-of-Accounts picker — options are `code` by default (matching
 * every posting endpoint's `categoryAccountCode`/`revenueAccountCode`
 * field), or `id` when used as a Journal filter. */
export function AccountSelect({
  id,
  type,
  value,
  onChange,
  required,
  placeholder = 'Select a category…',
  valueField = 'code',
  allowEmpty = false,
}: AccountSelectProps) {
  const { data, isLoading } = useAccounts(type);
  const options = (data ?? []).filter((account) => !account.archivedAt);

  return (
    <Select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      required={required}
      disabled={isLoading}
    >
      <option value="" disabled={!allowEmpty}>
        {isLoading ? 'Loading…' : placeholder}
      </option>
      {options.map((account) => (
        <option key={account.id} value={valueField === 'id' ? account.id : account.code}>
          {account.name} ({account.code})
        </option>
      ))}
    </Select>
  );
}
