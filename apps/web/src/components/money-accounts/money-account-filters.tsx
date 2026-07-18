import type { MoneyAccountType } from '@nfos/shared';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Select } from '@/components/ui/select.js';
import { Button } from '@/components/ui/button.js';
import { MONEY_ACCOUNT_TYPE_LABEL, MONEY_ACCOUNT_TYPES } from '@/lib/money-account-type.js';

export type MoneyAccountStatusFilter = 'active' | 'archived' | 'all';

export interface MoneyAccountFilterValues {
  search: string;
  type: MoneyAccountType | '';
  status: MoneyAccountStatusFilter;
}

export const DEFAULT_MONEY_ACCOUNT_FILTERS: MoneyAccountFilterValues = {
  search: '',
  type: '',
  status: 'active',
};

export interface MoneyAccountFiltersProps {
  value: MoneyAccountFilterValues;
  onChange: (value: MoneyAccountFilterValues) => void;
}

/**
 * Every field here filters the already-fetched list client-side — the
 * backend's Money Account list has no search/type query params (just
 * `includeArchived`), and with a handful of Money Locations per company
 * there's no pagination to work around. Nothing here computes a balance
 * or any other financial figure; it only narrows which fetched rows show.
 */
export function MoneyAccountFilters({ value, onChange }: MoneyAccountFiltersProps) {
  const isDefault =
    value.search === DEFAULT_MONEY_ACCOUNT_FILTERS.search &&
    value.type === DEFAULT_MONEY_ACCOUNT_FILTERS.type &&
    value.status === DEFAULT_MONEY_ACCOUNT_FILTERS.status;

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div className="space-y-1.5">
        <Label htmlFor="money-account-search">Search</Label>
        <Input
          id="money-account-search"
          value={value.search}
          onChange={(e) => onChange({ ...value, search: e.target.value })}
          placeholder="Search by name…"
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="money-account-type-filter">Type</Label>
        <Select
          id="money-account-type-filter"
          value={value.type}
          onChange={(e) => onChange({ ...value, type: e.target.value as MoneyAccountType | '' })}
        >
          <option value="">All types</option>
          {MONEY_ACCOUNT_TYPES.map((t) => (
            <option key={t} value={t}>
              {MONEY_ACCOUNT_TYPE_LABEL[t]}
            </option>
          ))}
        </Select>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="money-account-status-filter">Status</Label>
        <Select
          id="money-account-status-filter"
          value={value.status}
          onChange={(e) =>
            onChange({ ...value, status: e.target.value as MoneyAccountStatusFilter })
          }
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
          onClick={() => onChange(DEFAULT_MONEY_ACCOUNT_FILTERS)}
          disabled={isDefault}
          className="w-full"
        >
          Clear filters
        </Button>
      </div>
    </div>
  );
}
