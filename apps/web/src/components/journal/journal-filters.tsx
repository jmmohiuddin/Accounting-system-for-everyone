import type { JournalEntryType } from '@nfos/shared';
import type { JournalListFilters } from '@/api/endpoints/journal.js';
import { Select } from '@/components/ui/select.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Button } from '@/components/ui/button.js';
import { MoneyAccountSelect } from './money-account-select.js';
import { AccountSelect } from './account-select.js';
import { entryTypeLabel } from '@/lib/journal-entry-type.js';

const ALL_ENTRY_TYPES: JournalEntryType[] = [
  'REVENUE',
  'EXPENSE',
  'CAPITAL_CONTRIBUTION',
  'CAPITAL_RETURN',
  'PROFIT_ALLOCATION',
  'LOSS_ALLOCATION',
  'PROFIT_WITHDRAWAL',
  'FORMAL_EQUITY_ADJUSTMENT',
  'TRANSFER',
  'ASSET_CONVERSION',
  'FOUNDER_LOAN',
  'FOUNDER_LOAN_REPAYMENT',
  'OPENING_BALANCE',
  'REVERSAL',
];

export type JournalFilterValues = Pick<
  JournalListFilters,
  'entryType' | 'accountId' | 'moneyAccountId' | 'dateFrom' | 'dateTo'
>;

export interface JournalFiltersProps {
  value: JournalFilterValues;
  onChange: (value: JournalFilterValues) => void;
}

const EMPTY_FILTERS: JournalFilterValues = {};

export function JournalFilters({ value, onChange }: JournalFiltersProps) {
  const hasActiveFilters = Object.values(value).some((v) => v !== undefined && v !== '');

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      <div className="space-y-1.5">
        <Label htmlFor="filter-entry-type">Type</Label>
        <Select
          id="filter-entry-type"
          value={value.entryType ?? ''}
          onChange={(e) =>
            onChange({
              ...value,
              entryType: (e.target.value || undefined) as JournalEntryType | undefined,
            })
          }
        >
          <option value="">All types</option>
          {ALL_ENTRY_TYPES.map((type) => (
            <option key={type} value={type}>
              {entryTypeLabel(type)}
            </option>
          ))}
        </Select>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="filter-money-account">Money Location</Label>
        <MoneyAccountSelect
          id="filter-money-account"
          value={value.moneyAccountId ?? ''}
          onChange={(v) => onChange({ ...value, moneyAccountId: v || undefined })}
          placeholder="All locations"
          allowEmpty
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="filter-account">Account</Label>
        <AccountSelect
          id="filter-account"
          value={value.accountId ?? ''}
          onChange={(v) => onChange({ ...value, accountId: v || undefined })}
          placeholder="All accounts"
          valueField="id"
          allowEmpty
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="filter-date-from">From</Label>
        <Input
          id="filter-date-from"
          type="date"
          value={value.dateFrom ?? ''}
          onChange={(e) => onChange({ ...value, dateFrom: e.target.value || undefined })}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="filter-date-to">To</Label>
        <Input
          id="filter-date-to"
          type="date"
          value={value.dateTo ?? ''}
          onChange={(e) => onChange({ ...value, dateTo: e.target.value || undefined })}
        />
      </div>

      <div className="flex items-end">
        <Button
          type="button"
          variant="outline"
          onClick={() => onChange(EMPTY_FILTERS)}
          disabled={!hasActiveFilters}
          className="w-full"
        >
          Clear filters
        </Button>
      </div>
    </div>
  );
}
