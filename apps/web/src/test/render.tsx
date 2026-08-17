import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { ModeProvider, type Mode } from '@/mode';

/** Shared render wrapper for any component that needs TanStack Query
 * and/or routing context — every Journal Workspace test needs at least
 * one of these (form fields query select options; pages navigate).
 *
 * `ModeProvider` is included because any screen may call `useTerm()`, and
 * a component should not have to know whether its own test happens to
 * render a mode-aware child. `mode` defaults to Simple, matching the
 * product's own default (Document 8 §2.3). */
export function renderWithProviders(
  ui: ReactElement,
  {
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    mode = 'SIMPLE' as Mode,
  } = {},
) {
  return render(
    <QueryClientProvider client={queryClient}>
      <ModeProvider initialMode={mode}>
        <MemoryRouter>{ui}</MemoryRouter>
      </ModeProvider>
    </QueryClientProvider>,
  );
}
