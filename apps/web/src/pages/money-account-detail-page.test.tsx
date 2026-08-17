import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { MoneyAccountDto, PaginatedResponseDto, TimelineEntryDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { MoneyAccountDetailPage } from './money-account-detail-page.js';

const { getMoneyAccountMock, archiveMoneyAccountMock, renameMoneyAccountMock, getTimelineMock } =
  vi.hoisted(() => ({
    getMoneyAccountMock: vi.fn(),
    archiveMoneyAccountMock: vi.fn(),
    renameMoneyAccountMock: vi.fn(),
    getTimelineMock: vi.fn(),
  }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    moneyAccountsApi: {
      getMoneyAccount: getMoneyAccountMock,
      archiveMoneyAccount: archiveMoneyAccountMock,
      renameMoneyAccount: renameMoneyAccountMock,
    },
    timelineApi: { getTimeline: getTimelineMock },
  };
});

function account(overrides: Partial<MoneyAccountDto> = {}): MoneyAccountDto {
  return {
    id: 'ma1',
    type: 'BANK',
    name: 'Main Bank',
    balance: '5000.00',
    archivedAt: null,
    ...overrides,
  };
}

function timelinePage(items: TimelineEntryDto[] = []): PaginatedResponseDto<TimelineEntryDto> {
  return { items, nextCursor: null };
}

function renderDetail() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <MemoryRouter initialEntries={['/money-accounts/ma1']}>
          <Routes>
            <Route path="/money-accounts/:id" element={<MoneyAccountDetailPage />} />
            <Route path="/money-accounts" element={<div>Money Accounts List Page</div>} />
          </Routes>
        </MemoryRouter>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('MoneyAccountDetailPage', () => {
  it('renders name, type, status, and balance once loaded', async () => {
    getMoneyAccountMock.mockResolvedValue(account());
    getTimelineMock.mockResolvedValue(timelinePage());
    renderDetail();

    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());
    expect(screen.getByText('Bank')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByText('৳ 5,000.00')).toBeInTheDocument();
  });

  it('shows an Archive button for an active account, and archives on confirm', async () => {
    getMoneyAccountMock.mockResolvedValue(account());
    getTimelineMock.mockResolvedValue(timelinePage());
    archiveMoneyAccountMock.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderDetail();

    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Archive/ }));
    await user.click(screen.getByRole('button', { name: 'Archive account' }));

    await waitFor(() => expect(archiveMoneyAccountMock).toHaveBeenCalledWith('ma1'));
  });

  it('hides the Archive button for an already-archived account', async () => {
    getMoneyAccountMock.mockResolvedValue(account({ archivedAt: '2026-01-01T00:00:00.000Z' }));
    getTimelineMock.mockResolvedValue(timelinePage());
    renderDetail();

    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /^Archive$/ })).not.toBeInTheDocument();
  });

  it('renames the account via the Rename dialog', async () => {
    getMoneyAccountMock.mockResolvedValue(account());
    getTimelineMock.mockResolvedValue(timelinePage());
    renameMoneyAccountMock.mockResolvedValue(account({ name: 'Brac Bank' }));
    const user = userEvent.setup();
    renderDetail();

    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Rename' }));
    const input = screen.getByLabelText('Name');
    await user.clear(input);
    await user.type(input, 'Brac Bank');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(renameMoneyAccountMock).toHaveBeenCalledWith('ma1', 'Brac Bank'));
  });

  it('the "View in Journal" link is pre-filtered to this account', async () => {
    getMoneyAccountMock.mockResolvedValue(account());
    getTimelineMock.mockResolvedValue(timelinePage());
    renderDetail();

    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'View in Journal' })).toHaveAttribute(
      'href',
      '/journal?moneyAccountId=ma1',
    );
  });

  it('renders the recent-activity Timeline panel scoped to this account', async () => {
    getMoneyAccountMock.mockResolvedValue(account());
    getTimelineMock.mockResolvedValue(
      timelinePage([
        {
          id: 'e1',
          referenceNumber: 'JE-2026-000001',
          entryType: 'EXPENSE',
          date: '2026-01-15T00:00:00.000Z',
          description: 'Domain renewal',
          amount: '-1500.00',
          founderId: null,
          reversalOfEntryId: null,
        },
      ]),
    );
    renderDetail();

    await waitFor(() => expect(screen.getByText('Domain renewal')).toBeInTheDocument());
    expect(getTimelineMock).toHaveBeenCalledWith(
      expect.objectContaining({ moneyAccountId: 'ma1' }),
    );
  });

  it('shows an error alert when the account fails to load', async () => {
    const { ApiError } = await import('@/api');
    getMoneyAccountMock.mockRejectedValue(
      new ApiError({ error: { code: 'NOT_FOUND', message: 'Not found', requestId: 'r1' } }, 404),
    );
    renderDetail();

    await waitFor(() => expect(screen.getByText("Couldn't load this")).toBeInTheDocument());
  });
});
