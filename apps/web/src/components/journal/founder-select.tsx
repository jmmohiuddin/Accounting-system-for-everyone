import { useFounders } from '@/query';
import { Select } from '@/components/ui/select.js';

export interface FounderSelectProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  placeholder?: string;
}

export function FounderSelect({
  id,
  value,
  onChange,
  required,
  placeholder = 'Select a founder…',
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
      <option value="" disabled>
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
