import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ModeProvider } from '@/mode';
import { describeTier1Violations, findTier1Violations } from '@/mode';
import type { PaymentCalendarDto } from '@/api/endpoints/payment-calendar.js';
import { PaymentCalendarPage } from './payment-calendar-page.js';

const { getPaymentCalendarMock } = vi.hoisted(() => ({ getPaymentCalendarMock: vi.fn() }));
vi.mock('@/api/endpoints/payment-calendar.js', () => ({
  getPaymentCalendar: getPaymentCalendarMock,
}));

/**
 * The payment calendar page (FR-86).
 *
 * The figures in these fixtures are the SERVER's — every one of them
 * arrives computed and this page's job is to typeset them without adding,
 * subtracting or re-deciding anything. Several tests below therefore feed
 * deliberately inconsistent numbers (a shortfall the rows do not support, a
 * running balance that does not follow from the column beside it) and
 * assert the page renders what it was given. That is not laziness about the
 * fixture: it is the only way to prove the page is not quietly recomputing,
 * because a page that recomputes would "fix" them and look correct.
 */

/** The four sentences the service ships on every response, copied verbatim
 * from `payment-calendar.service.ts` so a test that asserts they reach the
 * screen is asserting the real ones. */
const LIMITATIONS = [
  'Only money you have written down is here. A payment nobody recorded — a rent day, a salary, a tax bill — does not appear, and this calendar cannot know it is missing.',
  'Money coming in is what you asked for, not what you will get. Every incoming amount is shown separately from the money you already have, and is never added into it.',
  'Repayments on a loan are what your agreement requires on each date. A repayment you have already made is not tracked against its date yet, so only dates still ahead are shown.',
];

function calendar(overrides: Partial<PaymentCalendarDto> = {}): PaymentCalendarDto {
  return {
    generatedAt: '2026-09-01T10:00:00.000Z',
    from: '2026-09-01T00:00:00.000Z',
    to: '2026-09-14T23:59:59.999Z',
    moneyYouHaveNow: {
      total: '50000.00',
      locations: [
        { id: 'ma-1', name: 'Main bank', balance: '48000.00' },
        { id: 'ma-2', name: 'Cash box', balance: '2000.00' },
      ],
    },
    totalGoingOut: '30000.00',
    totalGoingOutRecorded: '25000.00',
    totalGoingOutExpected: '5000.00',
    totalAlreadyOverdue: '4000.00',
    totalComingInExpected: '80000.00',
    weeks: [
      {
        startDate: '2026-09-01T00:00:00.000Z',
        endDate: '2026-09-07T23:59:59.999Z',
        goingOut: '30000.00',
        comingInExpected: '80000.00',
        moneyLeftIfNobodyPaysYou: '20000.00',
        moneyLeftIfEveryonePays: '100000.00',
      },
      {
        startDate: '2026-09-08T00:00:00.000Z',
        endDate: '2026-09-14T23:59:59.999Z',
        goingOut: '0.00',
        comingInExpected: '0.00',
        moneyLeftIfNobodyPaysYou: '20000.00',
        moneyLeftIfEveryonePays: '100000.00',
      },
    ],
    moneyOut: [
      {
        id: 'bill:b-1',
        kind: 'BILL',
        dueDate: '2026-07-15T00:00:00.000Z',
        name: 'Dhaka Paper Supply',
        detail: 'Bill BILL-1 — already past the date it was due, and still unpaid.',
        amount: '4000.00',
        basis: 'RECORDED',
        overdue: true,
        href: '/bills/b-1',
      },
      {
        id: 'subscription:s-1:2026-09-15',
        kind: 'SUBSCRIPTION_RENEWAL',
        dueDate: '2026-09-15T00:00:00.000Z',
        name: 'Design software',
        detail:
          'Design software — this app worked the date out from the renewal cycle. The amount is the one you registered; the real charge can differ.',
        amount: '5000.00',
        basis: 'EXPECTED',
        overdue: false,
        href: '/subscriptions/s-1',
      },
    ],
    moneyIn: [
      {
        id: 'invoice:i-1',
        dueDate: '2026-09-10T00:00:00.000Z',
        name: 'Beximco Ltd',
        detail:
          'Invoice INV-1 — the amount still owed to you, if it is paid on the day you asked for.',
        amount: '80000.00',
        basis: 'EXPECTED',
        overdue: false,
        href: '/invoices/i-1',
      },
    ],
    shortfall: null,
    limitations: LIMITATIONS,
    ...overrides,
  };
}

function renderPage(mode: 'SIMPLE' | 'ACCOUNTING' = 'SIMPLE') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/payment-calendar']}>
        <ModeProvider initialMode={mode}>
          <PaymentCalendarPage />
        </ModeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('PaymentCalendarPage', () => {
  it('FR-86: shows what you owe and when, against the money you will have', async () => {
    getPaymentCalendarMock.mockResolvedValue(calendar());
    renderPage();

    // The heading is outside the query boundary and paints immediately, so
    // waiting on it would prove nothing about the data ever arriving.
    expect(screen.getByRole('heading', { name: /What you owe and when/ })).toBeInTheDocument();
    expect(await screen.findByText('Dhaka Paper Supply')).toBeInTheDocument();
    expect(screen.getByText('Design software')).toBeInTheDocument();
    expect(screen.getByText('Beximco Ltd')).toBeInTheDocument();
  });

  describe('a projection is never presented as a fact', () => {
    it('shows the money you have without a single promise folded into it', async () => {
      // The failure the whole screen is built around: one confident total
      // that mixes 50,000 in the bank with 80,000 somebody has promised, a
      // payment promised against it, and a customer who pays three weeks
      // late.
      getPaymentCalendarMock.mockResolvedValue(calendar());
      renderPage();

      const panel = await screen.findByRole('region', { name: /Money you have right now/ });
      expect(within(panel).getByText('৳ 50,000.00')).toBeInTheDocument();
      expect(within(panel).queryByText(/80,000/)).not.toBeInTheDocument();
      expect(
        within(panel).getByText(/Nothing anybody has promised you is in this figure/),
      ).toBeInTheDocument();
    });

    it('gives the two running balances two columns, not one with a caveat', async () => {
      getPaymentCalendarMock.mockResolvedValue(calendar());
      renderPage();

      await screen.findByRole('table');
      expect(
        screen.getByRole('columnheader', { name: /Left if nobody pays you/ }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('columnheader', { name: /Left if everyone pays on time/ }),
      ).toBeInTheDocument();
    });

    it('marks an amount the server worked out as an estimate, and an agreed one not at all', async () => {
      // A chip on every row is a chip nobody reads. The thing worth
      // flagging is the estimate, and the reader learns that an unflagged
      // row is one somebody agreed to.
      getPaymentCalendarMock.mockResolvedValue(calendar());
      renderPage();

      await screen.findByText('Design software');
      expect(screen.getAllByText('Estimate')).toHaveLength(1);
    });

    it('says every incoming amount is an estimate, above the list rather than per row', async () => {
      getPaymentCalendarMock.mockResolvedValue(calendar());
      renderPage();

      await screen.findByText('Beximco Ltd');
      expect(
        screen.getByText(/It is money you have asked for, not money you have/),
      ).toBeInTheDocument();
    });

    it('renders the server’s running balance verbatim, even when the rows do not explain it', async () => {
      // Proof the page is not recomputing. If it were, it would derive
      // 50,000 - 30,000 = 20,000 and this fixture's deliberately different
      // 12,345.00 would never reach the screen.
      getPaymentCalendarMock.mockResolvedValue(
        calendar({
          weeks: [
            {
              startDate: '2026-09-01T00:00:00.000Z',
              endDate: '2026-09-07T23:59:59.999Z',
              goingOut: '30000.00',
              comingInExpected: '80000.00',
              moneyLeftIfNobodyPaysYou: '12345.00',
              moneyLeftIfEveryonePays: '92345.00',
            },
          ],
        }),
      );
      renderPage();

      await screen.findByRole('table');
      expect(screen.getByText('12,345.00')).toBeInTheDocument();
    });
  });

  describe('the shortfall', () => {
    it('names the week in a panel, so it cannot be missed in a column', async () => {
      getPaymentCalendarMock.mockResolvedValue(
        calendar({
          shortfall: {
            weekStartDate: '2026-09-01T00:00:00.000Z',
            weekEndDate: '2026-09-07T23:59:59.999Z',
            shortBy: '2300.00',
            coveredIfEveryonePays: true,
          },
        }),
      );
      renderPage();

      await waitFor(() =>
        expect(
          screen.getByText(/You run out of money in the week of 1 September 2026/),
        ).toBeInTheDocument(),
      );
    });

    it('states the gap as a positive magnitude, never as a negative balance (N-03)', async () => {
      getPaymentCalendarMock.mockResolvedValue(
        calendar({
          shortfall: {
            weekStartDate: '2026-09-01T00:00:00.000Z',
            weekEndDate: '2026-09-07T23:59:59.999Z',
            shortBy: '2300.00',
            coveredIfEveryonePays: false,
          },
        }),
      );
      renderPage();

      const alert = await screen.findByRole('alert');
      expect(within(alert).getByText(/৳ 2,300\.00 short/)).toBeInTheDocument();
      expect(within(alert).queryByText(/-৳/)).not.toBeInTheDocument();
    });

    it('writes "covered" so it cannot be read as reassurance', async () => {
      // `coveredIfEveryonePays: true` means the gap closes ONLY if every
      // customer pays on the day they were asked to. A sentence that read
      // "you will be fine" would be the calendar lying about a condition it
      // cannot control.
      getPaymentCalendarMock.mockResolvedValue(
        calendar({
          shortfall: {
            weekStartDate: '2026-09-01T00:00:00.000Z',
            weekEndDate: '2026-09-07T23:59:59.999Z',
            shortBy: '2300.00',
            coveredIfEveryonePays: true,
          },
        }),
      );
      renderPage();

      const alert = await screen.findByRole('alert');
      expect(within(alert).getByText(/If any of them is late, it does not/)).toBeInTheDocument();
    });

    it('says the gap does not close at all when even the optimistic line is short', async () => {
      getPaymentCalendarMock.mockResolvedValue(
        calendar({
          shortfall: {
            weekStartDate: '2026-09-01T00:00:00.000Z',
            weekEndDate: '2026-09-07T23:59:59.999Z',
            shortBy: '2300.00',
            coveredIfEveryonePays: false,
          },
        }),
      );
      renderPage();

      const alert = await screen.findByRole('alert');
      expect(
        within(alert).getByText(/Even if everyone who owes you pays.*the gap does not close/),
      ).toBeInTheDocument();
    });

    it('shows no panel at all when the money never runs out', async () => {
      getPaymentCalendarMock.mockResolvedValue(calendar({ shortfall: null }));
      renderPage();

      await screen.findByRole('table');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  describe('C-01 — no figure is coloured by its sign', () => {
    it('renders a negative running balance in the same ink as a positive one', async () => {
      // "A calendar may signal urgency; an amount is not red for being
      // large." The brackets (N-03) carry the sign and the chip on the row
      // carries the urgency — the digits are typeset identically either
      // way.
      getPaymentCalendarMock.mockResolvedValue(
        calendar({
          shortfall: {
            weekStartDate: '2026-09-01T00:00:00.000Z',
            weekEndDate: '2026-09-07T23:59:59.999Z',
            shortBy: '2300.00',
            coveredIfEveryonePays: false,
          },
          weeks: [
            {
              startDate: '2026-09-01T00:00:00.000Z',
              endDate: '2026-09-07T23:59:59.999Z',
              goingOut: '30000.00',
              comingInExpected: '0.00',
              moneyLeftIfNobodyPaysYou: '-2300.00',
              moneyLeftIfEveryonePays: '-1100.00',
            },
            {
              startDate: '2026-09-08T00:00:00.000Z',
              endDate: '2026-09-14T23:59:59.999Z',
              goingOut: '0.00',
              comingInExpected: '0.00',
              moneyLeftIfNobodyPaysYou: '2300.00',
              moneyLeftIfEveryonePays: '4400.00',
            },
          ],
        }),
      );
      renderPage();

      await screen.findByRole('table');
      // Same column, two rows: one below zero, one above. Comparing across
      // columns would prove nothing, because the optimistic column is muted
      // on purpose — that is a hierarchy decision, not a sign one.
      const negative = screen.getByText('(2,300.00)');
      const positive = screen.getByText('2,300.00');
      expect(negative.className).toBe(positive.className);
      // And the urgency IS signalled — just not by the colour of a number.
      expect(screen.getByText('Short')).toBeInTheDocument();
    });
  });

  describe('dates', () => {
    it('renders every date in UTC, so a due date never moves west of Greenwich', async () => {
      // The window ends at 2026-09-14T23:59:59.999Z. In any timezone ahead
      // of UTC that instant is the 15th, and a calendar that headed itself
      // with the wrong last day would be wrong about the one thing it is
      // for. `statement-format.ts` pins the zone; this is what notices if
      // that ever changes.
      getPaymentCalendarMock.mockResolvedValue(calendar());
      renderPage();

      await waitFor(() =>
        expect(screen.getByText('1 September 2026 to 14 September 2026')).toBeInTheDocument(),
      );
      // And a bill stored at UTC midnight keeps its own day.
      expect(screen.getByText(/15 Jul 2026/)).toBeInTheDocument();
    });
  });

  describe('what it cannot tell you', () => {
    it('states its limits even when there is nothing due at all', async () => {
      // An empty calendar looks like a clean bill of health, and that is
      // exactly when "only money you have written down is here" matters
      // most — the rent nobody recorded is invisible to this screen and the
      // screen has to say so.
      getPaymentCalendarMock.mockResolvedValue(
        calendar({
          moneyOut: [],
          moneyIn: [],
          totalGoingOut: '0.00',
          totalComingInExpected: '0.00',
        }),
      );
      renderPage();

      await screen.findByText('You have nothing to pay in this period');
      for (const limitation of LIMITATIONS) {
        expect(screen.getByText(limitation)).toBeInTheDocument();
      }
    });
  });

  describe('modes', () => {
    it('names the screen for the reader in each mode, on one route', async () => {
      getPaymentCalendarMock.mockResolvedValue(calendar());
      renderPage('ACCOUNTING');

      await waitFor(() =>
        expect(screen.getByRole('heading', { name: /Payment calendar/ })).toBeInTheDocument(),
      );
    });
  });

  describe('V-01 — no Tier 1 term in Simple mode', () => {
    it.each([
      ['loaded', () => calendar()],
      [
        'empty',
        () => calendar({ moneyOut: [], moneyIn: [], shortfall: null, totalGoingOut: '0.00' }),
      ],
      [
        'short',
        () =>
          calendar({
            shortfall: {
              weekStartDate: '2026-09-01T00:00:00.000Z',
              weekEndDate: '2026-09-07T23:59:59.999Z',
              shortBy: '2300.00',
              coveredIfEveryonePays: false,
            },
          }),
      ],
    ])('%s', async (_name, fixture) => {
      // §13.3 says the leaks are almost always in error text and empty
      // states, "because both are written last and reviewed least" — so
      // every state this page can be in is rendered, not only the happy
      // one. The prose in the loaded state is the API's own, rendered
      // verbatim, which is why the service has a matching sweep of its own.
      getPaymentCalendarMock.mockResolvedValue(fixture());
      const { container } = renderPage('SIMPLE');

      await screen.findByRole('heading', { name: /What you owe and when/ });
      await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());

      const violations = findTier1Violations(container);
      expect(violations, describeTier1Violations(violations)).toEqual([]);
    });

    it('is guarded in the failure state too', async () => {
      getPaymentCalendarMock.mockRejectedValue(new Error('offline'));
      const { container } = renderPage('SIMPLE');

      await screen.findByText("Couldn't load this");
      const violations = findTier1Violations(container);
      expect(violations, describeTier1Violations(violations)).toEqual([]);
    });
  });
});
