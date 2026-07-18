import type { AccountType } from '@nfos/shared';
import { useAccounts } from '@/query';
import { Select } from '@/components/ui/select.js';

export interface AccountSelectProps {
  id: string;
  type: AccountType;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  placeholder?: string;
}

/** Chart-of-Accounts picker scoped to one account type (e.g. only EXPENSE
 * accounts for a category picker) — options are `code`, matching every
 * posting endpoint's `categoryAccountCode`/`revenueAccountCode` field. */
export function AccountSelect({
  id,
  type,
  value,
  onChange,
  required,
  placeholder = 'Select a category…',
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
      <option value="" disabled>
        {isLoading ? 'Loading…' : placeholder}
      </option>
      {options.map((account) => (
        <option key={account.code} value={account.code}>
          {account.name} ({account.code})
        </option>
      ))}
    </Select>
  );
}
