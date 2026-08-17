import type { ReactElement } from 'react';
import {
  useAssets,
  useBills,
  useClients,
  useDeals,
  useInvoices,
  useMoneyDeposits,
  useOfficeExpenses,
  useVendors,
} from '@/query';
import { Select } from '@/components/ui/select.js';
import type { Mode } from '@/mode';

/**
 * The eight kinds of record a document can be attached to, and how to pick
 * one of each.
 *
 * ── Why this is a registry rather than one big query ───────────────────
 *
 * `GET /documents` requires BOTH `linkedEntityType` and a `linkedEntityId`
 * that parses as a UUID (see `apps/api/src/routes/documents.ts`). There is
 * no endpoint that lists documents across records, so a vault page cannot
 * ask "give me everything" — it has to ask about one record at a time.
 * The gap is reported rather than worked around: fanning out one request
 * per record across eight registers would be client-side assembly of a
 * list the server should own, and it would get slower every month.
 *
 * ── Why each picker is its own component ───────────────────────────────
 *
 * Hooks cannot be called conditionally, so a single component holding all
 * eight list hooks would fetch all eight registers the moment the page
 * opened — eight requests to answer a question the reader has not asked
 * yet. Mounting only the chosen type's picker means exactly one register
 * is ever loaded.
 *
 * ── Why the labels are mode-aware ──────────────────────────────────────
 *
 * `mode/navigation.ts` already made these decisions and they have to agree:
 * a reader who found this page under "Equipment" in the sidebar should not
 * be asked to choose "Assets" once they arrive. Only the pair that
 * actually differs carries two names.
 */

export interface RecordPickerProps {
  id: string;
  value: string;
  onChange: (entityId: string) => void;
  /** Rendered as the first option — the "nothing chosen yet" state. */
  placeholder: string;
}

export interface DocumentSource {
  /** The `linkedEntityType` the API stores against a document. It must
   * match what the detail pages pass to `DocumentList`, or this page would
   * show an empty list for a record that has documents. */
  entityType: string;
  label: Record<Mode, string>;
  /** One record of this type, in words that identify it in a list. */
  Picker: (props: RecordPickerProps) => ReactElement;
}

/** Both modes use the same word. Spelled through a helper so the shape
 * stays uniform and the two that DO differ stand out. */
function both(label: string): Record<Mode, string> {
  return { SIMPLE: label, ACCOUNTING: label };
}

function isoDay(value: string): string {
  return value.slice(0, 10);
}

function RecordSelect({
  id,
  value,
  onChange,
  placeholder,
  options,
  loading,
}: RecordPickerProps & {
  options: { id: string; label: string }[];
  loading: boolean;
}) {
  return (
    <Select
      id={id}
      value={value}
      onChange={(fired) => onChange(fired.target.value)}
      disabled={loading}
    >
      <option value="">{loading ? 'Loading…' : placeholder}</option>
      {options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.label}
        </option>
      ))}
    </Select>
  );
}

/**
 * Every source, in the order the sidebar lists the registers they come
 * from, so a reader scanning this menu and the sidebar sees one order.
 */
export const DOCUMENT_SOURCES: readonly DocumentSource[] = [
  {
    entityType: 'client',
    label: both('Clients'),
    Picker: (props) => {
      const { data, isLoading } = useClients();
      return (
        <RecordSelect
          {...props}
          loading={isLoading}
          options={(data ?? []).map((client) => ({ id: client.id, label: client.name }))}
        />
      );
    },
  },
  {
    entityType: 'invoice',
    label: both('Invoices'),
    Picker: (props) => {
      const { data, isLoading } = useInvoices();
      return (
        <RecordSelect
          {...props}
          loading={isLoading}
          options={(data ?? []).map((invoice) => ({
            id: invoice.id,
            label: invoice.invoiceNumber,
          }))}
        />
      );
    },
  },
  {
    entityType: 'vendor',
    label: both('Vendors'),
    Picker: (props) => {
      const { data, isLoading } = useVendors();
      return (
        <RecordSelect
          {...props}
          loading={isLoading}
          options={(data ?? []).map((vendor) => ({ id: vendor.id, label: vendor.name }))}
        />
      );
    },
  },
  {
    entityType: 'bill',
    label: both('Bills'),
    Picker: (props) => {
      const { data, isLoading } = useBills();
      return (
        <RecordSelect
          {...props}
          loading={isLoading}
          options={(data ?? []).map((bill) => ({ id: bill.id, label: bill.billNumber }))}
        />
      );
    },
  },
  {
    entityType: 'deal',
    label: both('Deals'),
    Picker: (props) => {
      const { data, isLoading } = useDeals();
      return (
        <RecordSelect
          {...props}
          loading={isLoading}
          options={(data ?? []).map((deal) => ({ id: deal.id, label: deal.title }))}
        />
      );
    },
  },
  {
    // §13.2 names the register for the thing on the shelf in Simple mode.
    entityType: 'asset',
    label: { SIMPLE: 'Equipment', ACCOUNTING: 'Assets' },
    Picker: (props) => {
      const { data, isLoading } = useAssets();
      return (
        <RecordSelect
          {...props}
          loading={isLoading}
          options={(data ?? []).map((asset) => ({ id: asset.id, label: asset.name }))}
        />
      );
    },
  },
  {
    entityType: 'office-expense',
    label: both('Office Expenses'),
    Picker: (props) => {
      const { data, isLoading } = useOfficeExpenses();
      return (
        <RecordSelect
          {...props}
          loading={isLoading}
          options={(data ?? []).map((expense) => ({
            id: expense.id,
            // Dated first so the list sorts and scans by date, then the
            // words that tell two same-day expenses apart. No amount: a
            // figure in a picker is a figure this screen would be
            // formatting and re-presenting for no decision it supports.
            label: `${isoDay(expense.date)} — ${expense.description ?? expense.category}`,
          }))}
        />
      );
    },
  },
  {
    entityType: 'money-deposit',
    label: both('Money Added'),
    Picker: (props) => {
      const { data, isLoading } = useMoneyDeposits();
      return (
        <RecordSelect
          {...props}
          loading={isLoading}
          options={(data ?? []).map((deposit) => ({
            id: deposit.id,
            label: `${isoDay(deposit.date)} — ${deposit.note ?? deposit.reason}`,
          }))}
        />
      );
    },
  },
];

export function sourceFor(entityType: string): DocumentSource | undefined {
  return DOCUMENT_SOURCES.find((source) => source.entityType === entityType);
}
