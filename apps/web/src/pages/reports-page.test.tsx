import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { FounderSummaryDto } from '@nfos/shared';
import { ReportsPage } from './reports-page.js';

const { listFoundersMock } = vi.hoisted(() => ({ listFoundersMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, foundersApi: { listFounders: listFoundersMock } };
});

const FOUNDERS: FounderSummaryDto[] = [
  { id: 'f1', name: 'Abul Bashar Maruf', mfaEnabled: false },
  { id: 'f2', name: 'Mohiuddin R', mfaEnabled: false },
];

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/reports']}>
        <Routes>
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/reports/trial-balance" element={<div>Trial Balance Page</div>} />
          <Route
            path="/reports/founder-equity/:founderId"
            element={<div>Founder Equity Page</div>}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ReportsPage', () => {
  it('always shows a Trial Balance card', async () => {
    listFoundersMock.mockResolvedValue(FOUNDERS);
    renderPage();

    await waitFor(() => expect(screen.getByText('Trial Balance')).toBeInTheDocument());
  });

  it('shows one Equity Statement card per founder', async () => {
    listFoundersMock.mockResolvedValue(FOUNDERS);
    renderPage();

    await waitFor(() =>
      expect(screen.getByText('Abul Bashar Maruf — Equity Statement')).toBeInTheDocument(),
    );
    expect(screen.getByText('Mohiuddin R — Equity Statement')).toBeInTheDocument();
  });

  it('navigates to the Trial Balance report on click', async () => {
    listFoundersMock.mockResolvedValue(FOUNDERS);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Trial Balance')).toBeInTheDocument());
    await user.click(screen.getAllByRole('button', { name: 'View' })[0]!);

    expect(screen.getByText('Trial Balance Page')).toBeInTheDocument();
  });

  it("navigates to a founder's Equity Statement report on click", async () => {
    listFoundersMock.mockResolvedValue(FOUNDERS);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() =>
      expect(screen.getByText('Abul Bashar Maruf — Equity Statement')).toBeInTheDocument(),
    );
    const card = screen.getByText('Abul Bashar Maruf — Equity Statement').closest('div.rounded-lg');
    const button = card?.querySelector('button');
    await user.click(button!);

    expect(screen.getByText('Founder Equity Page')).toBeInTheDocument();
  });
});
