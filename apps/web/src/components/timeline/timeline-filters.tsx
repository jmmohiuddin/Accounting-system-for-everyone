import type { JournalEntryType } from '@nfos/shared';
import type { TimelineFilters as TimelineFilterParams } from '@/api/endpoints/timeline.js';
import { Select } from '@/components/ui/select.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Button } from '@/components/ui/button.js';
import { MoneyAccountSelect } from '@/components/journal/money-account-select.js';
import { FounderSelect } from '@/components/journal/founder-select.js';
import { TIMELINE_FILTERABLE_ENTRY_TYPES, entryTypeLabel } from '@/lib/journal-entry-type.js';

export type TimelineFilterValues = Pick<
  TimelineFilterParams,
  'entryType' | 'founderId' | 'moneyAccountId' | 'dateFrom' | 'dateTo'
>;

export interface TimelineFiltersProps {
  value: TimelineFilterValues;
  onChange: (value: TimelineFilterValues) => void;
}

const EMPTY_FILTERS: TimelineFilterValues = {};

export function TimelineFilters({ value, onChange }: TimelineFiltersProps) {
  const hasActiveFilters = Object.values(value).some((v) => v !== undefined && v !== '');

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      <div className="space-y-1.5">
        <Label htmlFor="timeline-filter-entry-type">Event type</Label>
        <Select
          id="timeline-filter-entry-type"
          value={value.entryType ?? ''}
          onChange={(e) =>
            onChange({
              ...value,
              entryType: (e.target.value || undefined) as JournalEntryType | undefined,
            })
          }
        >
          <option value="">All event types</option>
          {TIMELINE_FILTERABLE_ENTRY_TYPES.map((type) => (
            <option key={type} value={type}>
              {entryTypeLabel(type)}
            </option>
          ))}
        </Select>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="timeline-filter-founder">Founder</Label>
        <FounderSelect
          id="timeline-filter-founder"
          value={value.founderId ?? ''}
          onChange={(v) => onChange({ ...value, founderId: v || undefined })}
          placeholder="All founders"
          allowEmpty
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="timeline-filter-money-account">Money Location</Label>
        <MoneyAccountSelect
          id="timeline-filter-money-account"
          value={value.moneyAccountId ?? ''}
          onChange={(v) => onChange({ ...value, moneyAccountId: v || undefined })}
          placeholder="All locations"
          allowEmpty
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="timeline-filter-date-from">From</Label>
        <Input
          id="timeline-filter-date-from"
          type="date"
          value={value.dateFrom ?? ''}
          onChange={(e) => onChange({ ...value, dateFrom: e.target.value || undefined })}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="timeline-filter-date-to">To</Label>
        <Input
          id="timeline-filter-date-to"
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
