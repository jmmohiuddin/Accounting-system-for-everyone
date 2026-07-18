import { useJournalEntries } from '@/query';
import { PlaceholderPage } from './placeholder-page.js';

export function JournalPage() {
  const { data, isLoading, isError, error } = useJournalEntries({ limit: 20 });
  return (
    <PlaceholderPage
      title="Journal"
      isLoading={isLoading}
      isError={isError}
      error={error}
      data={data}
    />
  );
}
