import { useDashboard } from '@/query';
import { PlaceholderPage } from './placeholder-page.js';

export function DashboardPage() {
  const { data, isLoading, isError, error } = useDashboard();
  return (
    <PlaceholderPage
      title="Dashboard"
      isLoading={isLoading}
      isError={isError}
      error={error}
      data={data}
    />
  );
}
