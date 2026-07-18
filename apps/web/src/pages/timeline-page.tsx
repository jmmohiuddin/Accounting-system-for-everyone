import { useTimeline } from '@/query';
import { PlaceholderPage } from './placeholder-page.js';

export function TimelinePage() {
  const { data, isLoading, isError, error } = useTimeline({ limit: 20 });
  return (
    <PlaceholderPage
      title="Timeline"
      isLoading={isLoading}
      isError={isError}
      error={error}
      data={data}
    />
  );
}
