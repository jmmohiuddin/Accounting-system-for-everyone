import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { MoneySnapshotDto } from '@nfos/shared';
import { makeMoneySnapshot } from '@/test/dashboard-fixture.js';
import { MoneySnapshotWidget } from './money-snapshot-widget.js';

function renderWidget(snapshotDto: MoneySnapshotDto) {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<MoneySnapshotWidget snapshot={snapshotDto} />} />
        <Route path="/money-accounts" element={<div>Money Accounts Page</div>} />
        <Route path="/money-accounts/:id" element={<div>Money Account Detail Page</div>} />
        <Route path="/reports/balance-sheet" element={<div>Balance Sheet Page</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

/** The `StatCard` that carries a given label, so a test can assert that a
 * figure sits under the RIGHT label rather than merely somewhere on screen —
 * which is the whole defect here: the headline figure was correct-looking
 * and described the wrong thing. */
function cardLabelled(label: string): HTMLElement {
  return screen.getByRole('heading', { name: label }).closest('div')!.parentElement!;
}

describe('MoneySnapshotWidget', () => {
  it('renders the three figures that compose a position, each under its own label', () => {
    renderWidget(makeMoneySnapshot());
    // What you own, minus what you owe, leaves what's left. The headline
    // used to be liquid plus one fixed-asset account with nothing
    // subtracted, which is why the liabilities figure has to be on screen
    // beside it: a net worth with no debts shown next to it is a number a
    // reader cannot check.
    expect(cardLabelled('What you own')).toHaveTextContent('৳ 1,80,000.00');
    expect(cardLabelled('What you owe')).toHaveTextContent('৳ 40,000.00');
    expect(cardLabelled("What's left")).toHaveTextContent('৳ 1,40,000.00');
  });

  it("does not label the company's figure with the founder's own term", () => {
    // "What I Actually Own" is the product's term for a FOUNDER'S personal
    // share (`founder-equity-widget`, `founder-settings-page`), and the
    // founder widget renders directly below this one on the dashboard. The
    // same phrase over two different figures on one screen teaches the
    // reader that it means neither.
    renderWidget(makeMoneySnapshot());
    expect(screen.queryByText('What I Actually Own')).not.toBeInTheDocument();
  });

  it('states liquid cash as a PART of what you own, never as a figure to add to it', () => {
    renderWidget(makeMoneySnapshot());
    // The old layout set "Liquid" beside "Company Assets" as two cards, and
    // a reader adding them got 3,30,000 for a business worth 1,40,000. The
    // sentence is load-bearing: it says "of that", so there is nothing left
    // to add.
    expect(
      screen.getByText('৳ 1,50,000.00 of that is cash you can spend today'),
    ).toBeInTheDocument();
  });

  it('renders a negative net worth in parentheses rather than hiding it (N-03)', () => {
    renderWidget(
      makeMoneySnapshot({
        moneyLocations: [
          { moneyAccountId: 'ma1', name: 'Main Bank', type: 'BANK', balance: '50000.00' },
        ],
        totalLiquid: '50000.00',
        totalAssets: '50000.00',
        totalLiabilities: '80000.00',
        totalEquity: '-30000.00',
        totalNetWorth: '-30000.00',
      }),
    );
    // A business that owes more than it owns is a fact the founder needs
    // stated plainly. Parentheses, not a minus sign (N-03), and certainly
    // not a floor at zero.
    expect(screen.getByText('(৳ 30,000.00)')).toBeInTheDocument();
  });

  it('lists every money location by name and balance', () => {
    renderWidget(makeMoneySnapshot());
    expect(screen.getByText('Main Bank')).toBeInTheDocument();
    expect(screen.getByText('Office Cash')).toBeInTheDocument();
    expect(screen.getByText('৳ 1,20,000.00')).toBeInTheDocument();
    expect(screen.getByText('৳ 30,000.00')).toBeInTheDocument();
  });

  it('each money location links to its detail page (Dashboard -> Money Accounts reference link)', () => {
    renderWidget(makeMoneySnapshot());
    expect(screen.getByRole('link', { name: /Main Bank/ })).toHaveAttribute(
      'href',
      '/money-accounts/ma1',
    );
  });

  it('leads to the statement the figures came from (FR-178)', () => {
    renderWidget(makeMoneySnapshot());
    // A headline number with no path to the entries behind it is a number
    // the founder has to take on trust.
    expect(screen.getByRole('link', { name: 'See what you own & owe' })).toHaveAttribute(
      'href',
      '/reports/balance-sheet',
    );
  });

  it('shows an empty state with an action into Money Accounts when there are none', async () => {
    const user = userEvent.setup();
    renderWidget(makeMoneySnapshot({ moneyLocations: [], totalLiquid: '0.00' }));
    expect(screen.getByText('No money accounts yet')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add Money Account' }));
    expect(screen.getByText('Money Accounts Page')).toBeInTheDocument();
  });

  it('says the position does not tie out rather than quietly picking a figure', () => {
    // The server derives net worth by subtracting what you owe from what you
    // own, and equity from the equity and temporary accounts — two
    // independent answers to the same question. They can only disagree if
    // the ledger was edited outside the app, and when they do the founder
    // has to be TOLD, because "which of these two is right" is not a
    // question a widget can answer by choosing the prettier number.
    renderWidget(
      makeMoneySnapshot({
        totalEquity: '90000.00',
        totalNetWorth: '140000.00',
        positionTiesOut: false,
      }),
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent("These two figures don't agree");
    // Both figures are named, so a reader can see the size of the gap.
    expect(alert).toHaveTextContent('৳ 1,40,000.00');
    expect(alert).toHaveTextContent('৳ 90,000.00');
  });

  it('stays quiet when the position ties out', () => {
    // An integrity warning that appears on every render is a warning nobody
    // reads by the time it matters (C-03).
    renderWidget(makeMoneySnapshot());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('exposes an accessible section heading', () => {
    renderWidget(makeMoneySnapshot());
    expect(screen.getByRole('heading', { name: 'Money Snapshot' })).toBeInTheDocument();
  });
});
