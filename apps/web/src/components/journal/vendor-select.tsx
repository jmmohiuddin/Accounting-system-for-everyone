import { useVendors } from '@/query';
import { Select } from '@/components/ui/select.js';

export interface VendorSelectProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** A-11 — set by `FormField` so an error message is programmatically
   * associated with this control, not merely adjacent to it. */
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
}

/** Registered-Vendor picker (Architecture §14.2's Vendor entity) — always
 * optional (founder decision 2026-07-30: a Subscription may exist with or
 * without a linked Vendor), so the empty option is always a real,
 * selectable choice rather than a disabled prompt. */
export function VendorSelect({
  id,
  value,
  onChange,
  placeholder = 'No vendor',
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
}: VendorSelectProps) {
  const { data, isLoading } = useVendors(false);

  return (
    <Select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={isLoading}
      aria-describedby={describedBy}
      aria-invalid={invalid}
    >
      <option value="">{isLoading ? 'Loading…' : placeholder}</option>
      {(data ?? []).map((vendor) => (
        <option key={vendor.id} value={vendor.id}>
          {vendor.name}
        </option>
      ))}
    </Select>
  );
}
