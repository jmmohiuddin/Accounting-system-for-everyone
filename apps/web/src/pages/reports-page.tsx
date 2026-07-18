import { useTrialBalance } from '@/query';
import { PlaceholderPage } from './placeholder-page.js';

export function ReportsPage() {
  const { data, isLoading, isError, error } = useTrialBalance();
  return (
    <PlaceholderPage
      title="Reports"
      isLoading={isLoading}
      isError={isError}
      error={error}
      data={data}
    />
  );
}
