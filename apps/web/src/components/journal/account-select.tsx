import type { AccountType } from '@nfos/shared';
import { useAccounts } from '@/query';
import { Select } from '@/components/ui/select.js';
import { useIsSimpleMode } from '@/components/learning';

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
  /** A-11 — set by `FormField` so an error message is programmatically
   * associated with this control, not merely adjacent to it. */
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
}

/**
 * Chart-of-Accounts picker — options are `code` by default (matching
 * every posting endpoint's `categoryAccountCode`/`revenueAccountCode`
 * field), or `id` when used as a Journal filter.
 *
 * ── Why the code is conditional (V-01, §13.3) ───────────────────────────
 *
 * "Account code or number" is a **Tier 1** banned term in Simple mode, and
 * this one component is the widest leak of it in the product: it feeds the
 * posting forms and a dozen register dialogs, so an option reading
 * `Office Expenses (6900)` puts a raw GL code in front of an owner on every
 * screen where they record anything. In Simple mode the code is therefore
 * **absent from the DOM**, not dimmed and not hidden with CSS — V-01b, for
 * the reason V-01b gives: hidden-but-present text is still selected, still
 * copied, still printed and still read aloud.
 *
 * The `value` submitted is unchanged in both modes. Mode is presentation
 * only (M-02): the same option posts the same account code either way.
 *
 * The mode is read through the learning layer's seam (`useIsSimpleMode`,
 * bridged onto `src/mode/` by `LearningModeBridge` in `main.tsx`) rather
 * than through `useMode()` directly, because `useMode()` throws outside a
 * `ModeProvider` and this component is mounted by ~20 screens whose tests
 * stand up no mode system at all. The seam defaults to Simple, which is the
 * product's own default and the safe direction to fail in: failing to Simple
 * hides a code, failing to Accounting shows one to an owner.
 */
export function AccountSelect({
  id,
  type,
  value,
  onChange,
  required,
  placeholder = 'Select a category…',
  valueField = 'code',
  allowEmpty = false,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
}: AccountSelectProps) {
  const { data, isLoading } = useAccounts(type);
  const isSimple = useIsSimpleMode();
  const options = (data ?? []).filter((account) => !account.archivedAt);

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
        <option key={account.id} value={valueField === 'id' ? account.id : account.code}>
          {isSimple ? account.name : `${account.name} (${account.code})`}
        </option>
      ))}
    </Select>
  );
}
