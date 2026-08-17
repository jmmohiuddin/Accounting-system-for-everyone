import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { findTier1Violations } from '@/mode';
import { LearningProvider } from './learning-context.js';
import { TermTooltip } from './term-tooltip.js';

const { getClientDueReportMock } = vi.hoisted(() => ({ getClientDueReportMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, clientDueApi: { getClientDueReport: getClientDueReportMock } };
});

function renderTerm(ui: ReactElement, mode: 'simple' | 'accounting' = 'simple') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <LearningProvider mode={mode}>{ui}</LearningProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('TermTooltip', () => {
  beforeEach(() => {
    getClientDueReportMock.mockReset();
    getClientDueReportMock.mockResolvedValue({
      companyTotalDue: '182500.00',
      overdueTotal: '0.00',
      aging: [],
      clients: [],
    });
  });

  it('reads as the Simple wording and opens on tap', async () => {
    const user = userEvent.setup();
    renderTerm(<TermTooltip concept="accountsReceivable" />);

    const trigger = screen.getByRole('button', { name: 'Money owed to you' });
    await user.click(trigger);

    expect(screen.getByText(/Work you have already delivered and billed/)).toBeInTheDocument();
  });

  it('shows the accounting term in Simple mode — V-02', async () => {
    const user = userEvent.setup();
    renderTerm(<TermTooltip concept="accountsReceivable" />);

    await user.click(screen.getByRole('button', { name: 'Money owed to you' }));

    expect(screen.getByText(/Also called: Accounts receivable/)).toBeInTheDocument();
  });

  it('shows the plain wording in Accounting mode, so the pairing works both ways', async () => {
    const user = userEvent.setup();
    renderTerm(<TermTooltip concept="accountsReceivable" />, 'accounting');

    await user.click(screen.getByRole('button', { name: 'Accounts receivable' }));

    expect(screen.getByText(/In plain words: Money owed to you/)).toBeInTheDocument();
  });

  it("shows the reader's own figure, formatted from the API's own string (A6)", async () => {
    const user = userEvent.setup();
    renderTerm(<TermTooltip concept="accountsReceivable" />);

    await user.click(screen.getByRole('button', { name: 'Money owed to you' }));

    expect(await screen.findByText('৳ 1,82,500.00')).toBeInTheDocument();
    expect(screen.getByText('Owed to you right now')).toBeInTheDocument();
  });

  it('fetches nothing until the reader actually opens it', async () => {
    renderTerm(<TermTooltip concept="accountsReceivable" />);

    await waitFor(() => expect(getClientDueReportMock).not.toHaveBeenCalled());
  });

  it('says so plainly when the figure cannot be read, rather than showing a zero', async () => {
    const user = userEvent.setup();
    getClientDueReportMock.mockRejectedValue(new Error('offline'));
    renderTerm(<TermTooltip concept="accountsReceivable" />);

    await user.click(screen.getByRole('button', { name: 'Money owed to you' }));

    expect(
      await screen.findByText('Your own figure could not be read just now.'),
    ).toBeInTheDocument();
  });

  it('is the explanation alone for a concept with no figure of your own', async () => {
    const user = userEvent.setup();
    renderTerm(<TermTooltip concept="grossProfit" />);

    await user.click(screen.getByRole('button', { name: 'Left after cost' }));

    expect(screen.getByText(/Your sales, minus what those sales cost you/)).toBeInTheDocument();
    expect(screen.queryByText(/could not be read/)).toBeNull();
  });

  it('leaks no Tier 1 vocabulary into an open panel in Simple mode (V-01)', async () => {
    const user = userEvent.setup();
    const { container } = renderTerm(<TermTooltip concept="grossProfit" />);

    await user.click(screen.getByRole('button', { name: 'Left after cost' }));

    expect(findTier1Violations(container)).toEqual([]);
  });

  it('offers an icon trigger with a real accessible name for use beside a figure', async () => {
    const user = userEvent.setup();
    renderTerm(<TermTooltip concept="grossProfit" variant="icon" />);

    await user.click(screen.getByRole('button', { name: 'What Left after cost means' }));

    expect(screen.getByRole('dialog')).toBeVisible();
  });

  it('links onward to the glossary, so the explanation is never a dead end', async () => {
    const user = userEvent.setup();
    renderTerm(<TermTooltip concept="grossProfit" />);

    await user.click(screen.getByRole('button', { name: 'Left after cost' }));

    expect(screen.getByRole('link', { name: 'Open in the glossary' })).toHaveAttribute(
      'href',
      '/glossary?term=grossProfit',
    );
  });
});
