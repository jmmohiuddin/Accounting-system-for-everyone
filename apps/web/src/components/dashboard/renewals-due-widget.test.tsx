import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { SubscriptionDto } from '@nfos/shared';
import { RenewalsDueWidget } from './renewals-due-widget.js';

function subscription(overrides: Partial<SubscriptionDto> = {}): SubscriptionDto {
  return {
    id: 'sub-1',
    name: 'GitHub',
    vendorId: null,
    categoryAccountId: 'acc-1',
    amount: '500.00',
    cycle: 'MONTHLY',
    nextRenewalDate: '2099-01-01T00:00:00.000Z',
    moneyAccountId: 'ma1',
    owningFounderId: 'founder-1',
    createdByFounderId: 'founder-1',
    archivedAt: null,
    createdAt: '2026-07-01T00:00:00.000Z',
    ...overrides,
  };
}

function renderWidget(subscriptions: SubscriptionDto[], reminderWindowDays = 14) {
  return render(
    <MemoryRouter>
      <RenewalsDueWidget subscriptions={subscriptions} reminderWindowDays={reminderWindowDays} />
    </MemoryRouter>,
  );
}

const FAR_FUTURE = '2099-01-01T00:00:00.000Z';
const PAST = '2020-01-01T00:00:00.000Z';

describe('RenewalsDueWidget', () => {
  it('shows an empty state when nothing is due soon or lapsed', () => {
    renderWidget([subscription({ nextRenewalDate: FAR_FUTURE })]);
    expect(screen.getByText('Nothing due soon')).toBeInTheDocument();
  });

  it('lists a lapsed subscription with its Lapsed badge', () => {
    renderWidget([subscription({ nextRenewalDate: PAST })]);
    expect(screen.getByText('GitHub')).toBeInTheDocument();
    expect(screen.getByText('Lapsed')).toBeInTheDocument();
  });

  it('excludes an archived subscription even if its date is overdue', () => {
    renderWidget([subscription({ nextRenewalDate: PAST, archivedAt: PAST })]);
    expect(screen.getByText('Nothing due soon')).toBeInTheDocument();
  });

  it('excludes a subscription whose renewal is far outside the window', () => {
    renderWidget([subscription({ nextRenewalDate: FAR_FUTURE })]);
    expect(screen.queryByText('GitHub')).not.toBeInTheDocument();
  });

  it('links each row to its subscription detail page', () => {
    renderWidget([subscription({ nextRenewalDate: PAST })]);
    expect(screen.getByRole('link', { name: 'GitHub' })).toHaveAttribute(
      'href',
      '/subscriptions/sub-1',
    );
  });

  it('links "View all subscriptions" to the register', () => {
    renderWidget([subscription({ nextRenewalDate: PAST })]);
    expect(screen.getByRole('link', { name: 'View all subscriptions' })).toHaveAttribute(
      'href',
      '/subscriptions',
    );
  });
});
