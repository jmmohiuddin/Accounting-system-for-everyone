import { useMoneyAccounts } from '@/query';
import { PlaceholderPage } from './placeholder-page.js';

export function MoneyAccountsPage() {
  const { data, isLoading, isError, error } = useMoneyAccounts();
  return (
    <PlaceholderPage
      title="Money Accounts"
      isLoading={isLoading}
      isError={isError}
      error={error}
      data={data}
    />
  );
}
