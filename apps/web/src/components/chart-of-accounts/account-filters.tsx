import type { AccountType } from '@nfos/shared';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Select } from '@/components/ui/select.js';
import { Button } from '@/components/ui/button.js';
import { ACCOUNT_TYPE_LABEL, ACCOUNT_TYPES } from '@/lib/account-type.js';

export type AccountStatusFilter = 'active' | 'archived' | 'all';

export interface AccountFilterValues {
  search: string;
  type: AccountType | '';
  status: AccountStatusFilter;
}

export const DEFAULT_ACCOUNT_FILTERS: AccountFilterValues = {
  search: '',
  type: '',
  status: 'active',
};

export interface AccountFiltersProps {
  value: AccountFilterValues;
  onChange: (value: AccountFilterValues) => void;
}

/**
 * Every field here filters the already-fetched Chart of Accounts client-side
 * — the backend's `/accounts` list only supports a `type` query param, and
 * with a fixed ~33-row Chart of Accounts there's nothing to paginate around.
 * Nothing here computes a balance or any other financial figure; it only
 * narrows which fetched rows show.
 */
export function AccountFilters({ value, onChange }: AccountFiltersProps) {
  const isDefault =
    value.search === DEFAULT_ACCOUNT_FILTERS.search &&
    value.type === DEFAULT_ACCOUNT_FILTERS.type &&
    value.status === DEFAULT_ACCOUNT_FILTERS.status;

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div className="space-y-1.5">
        <Label htmlFor="account-search">Search</Label>
        <Input
          id="account-search"
          value={value.search}
          onChange={(e) => onChange({ ...value, search: e.target.value })}
          placeholder="Search by name or code…"
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="account-type-filter">Type</Label>
        <Select
          id="account-type-filter"
          value={value.type}
          onChange={(e) => onChange({ ...value, type: e.target.value as AccountType | '' })}
        >
          <option value="">All types</option>
          {ACCOUNT_TYPES.map((t) => (
            <option key={t} value={t}>
              {ACCOUNT_TYPE_LABEL[t]}
            </option>
          ))}
        </Select>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="account-status-filter">Status</Label>
        <Select
          id="account-status-filter"
          value={value.status}
          onChange={(e) => onChange({ ...value, status: e.target.value as AccountStatusFilter })}
        >
          <option value="active">Active</option>
          <option value="archived">Archived</option>
          <option value="all">All</option>
        </Select>
      </div>

      <div className="flex items-end">
        <Button
          type="button"
          variant="outline"
          onClick={() => onChange(DEFAULT_ACCOUNT_FILTERS)}
          disabled={isDefault}
          className="w-full"
        >
          Clear filters
        </Button>
      </div>
    </div>
  );
}
