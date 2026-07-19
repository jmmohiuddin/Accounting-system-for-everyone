import { useFounders } from '@/query';
import { Select } from '@/components/ui/select.js';

export interface FounderSelectProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  placeholder?: string;
  /** True for filter usage: the placeholder is a real, selectable "no
   * filter" option rather than a disabled prompt (posting forms want the
   * opposite — a form field must not silently submit empty). */
  allowEmpty?: boolean;
}

export function FounderSelect({
  id,
  value,
  onChange,
  required,
  placeholder = 'Select a founder…',
  allowEmpty = false,
}: FounderSelectProps) {
  const { data, isLoading } = useFounders();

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
      {(data ?? []).map((founder) => (
        <option key={founder.id} value={founder.id}>
          {founder.name}
        </option>
      ))}
    </Select>
  );
}
