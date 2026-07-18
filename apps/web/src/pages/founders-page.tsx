import { useFounders } from '@/query';
import { PlaceholderPage } from './placeholder-page.js';

export function FoundersPage() {
  const { data, isLoading, isError, error } = useFounders();
  return (
    <PlaceholderPage
      title="Founders"
      isLoading={isLoading}
      isError={isError}
      error={error}
      data={data}
    />
  );
}
