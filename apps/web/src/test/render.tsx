import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';

/** Shared render wrapper for any component that needs TanStack Query
 * and/or routing context — every Journal Workspace test needs at least
 * one of these (form fields query select options; pages navigate). */
export function renderWithProviders(
  ui: ReactElement,
  { queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } }) } = {},
) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}
