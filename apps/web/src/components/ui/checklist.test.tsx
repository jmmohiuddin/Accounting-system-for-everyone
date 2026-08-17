import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Checklist, type ChecklistStep } from './checklist';

const STEPS: ChecklistStep[] = [
  {
    id: 'entries',
    title: 'Record everything for the month',
    status: 'done',
    completedLabel: 'Finished 2 September',
  },
  {
    id: 'reconcile',
    title: 'Match the bank statement',
    description: 'Tick off each line against what the bank says.',
    status: 'current',
    actionLabel: 'Reconcile now',
    onAction: vi.fn(),
  },
  {
    id: 'depreciation',
    title: 'Post depreciation',
    status: 'blocked',
    blockedBy: "the bank statement for August hasn't been imported",
    actionLabel: 'Post the charge',
    onAction: vi.fn(),
  },
  { id: 'lock', title: 'Lock the period', status: 'upcoming' },
];

describe('Checklist', () => {
  it('will not COMPILE a blocked step that cannot name its blocker (FR-140)', () => {
    // The enforcement is the type, not a code review. If `blockedBy` ever
    // becomes optional on a blocked step, `@ts-expect-error` goes unused and
    // `tsc` fails this file — which is the point.
    // @ts-expect-error — `blockedBy` is required when status is 'blocked'.
    const unnamed: ChecklistStep = { id: 'x', title: 'Post depreciation', status: 'blocked' };
    expect(unnamed.status).toBe('blocked');
  });

  it('names the blocker on a blocked step, in text, in the row (FR-140)', () => {
    render(<Checklist label="August close" steps={STEPS} />);

    const blocked = screen.getByText('Post depreciation').closest('li');
    expect(blocked).toHaveTextContent('Blocked');
    // The requirement: not "Blocked" alone, but WHAT it is waiting on.
    expect(blocked).toHaveTextContent('Waiting on:');
    expect(blocked).toHaveTextContent("the bank statement for August hasn't been imported");
  });

  it('carries every status as a word, never as a colour or icon alone (A-03/D6)', () => {
    render(<Checklist label="August close" steps={STEPS} />);
    expect(screen.getByText('Done')).toBeInTheDocument();
    expect(screen.getByText('Now')).toBeInTheDocument();
    expect(screen.getByText('Blocked')).toBeInTheDocument();
    expect(screen.getByText('Next')).toBeInTheDocument();
  });

  it('states progress as a rendered figure, not an animated count', () => {
    render(<Checklist label="August close" steps={STEPS} />);
    // §10: never animate a number counting up. The figure is simply printed.
    expect(screen.getByText('1 of 4 done')).toBeInTheDocument();
  });

  it('is fully operable from the keyboard, and only the current step can act', async () => {
    const user = userEvent.setup();
    const reconcile = vi.fn();
    const depreciate = vi.fn();
    render(
      <Checklist
        label="August close"
        steps={[
          STEPS[0]!,
          {
            id: 'reconcile',
            title: 'Match the bank statement',
            status: 'current',
            actionLabel: 'Reconcile now',
            onAction: reconcile,
          },
          {
            id: 'depreciation',
            title: 'Post depreciation',
            status: 'blocked',
            blockedBy: "the bank statement for August hasn't been imported",
            actionLabel: 'Post the charge',
            onAction: depreciate,
          },
          STEPS[3]!,
        ]}
      />,
    );

    await user.tab();
    expect(screen.getByRole('button', { name: 'Reconcile now' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(reconcile).toHaveBeenCalledOnce();

    // The blocked step's action is present but not yet available.
    const blockedAction = screen.getByRole('button', { name: 'Post the charge' });
    expect(blockedAction).toBeDisabled();
    await user.click(blockedAction);
    expect(depreciate).not.toHaveBeenCalled();
  });

  it('read-only REMOVES the actions rather than greying them (§6.4)', () => {
    render(<Checklist label="August close" steps={STEPS} readOnly />);

    // The distinction: a Viewer sees no dimmed buttons, because a screen of
    // dimmed buttons reads as broken rather than as scoped.
    expect(screen.queryByRole('button', { name: 'Reconcile now' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Post the charge' })).not.toBeInTheDocument();

    // Everything they came to read is still there, at full contrast.
    expect(screen.getByText('Match the bank statement')).toBeInTheDocument();
    expect(screen.getByText(/hasn't been imported/)).toBeInTheDocument();
    expect(screen.getByText('1 of 4 done')).toBeInTheDocument();
    expect(screen.getByText(/Read-only/)).toBeInTheDocument();
  });

  it('disabled KEEPS the actions and dims them — "not right now"', () => {
    render(<Checklist label="August close" steps={STEPS} disabled />);

    const action = screen.getByRole('button', { name: 'Reconcile now' });
    expect(action).toBeInTheDocument();
    expect(action).toBeDisabled();
    // And it never claims to be read-only.
    expect(screen.queryByText(/Read-only/)).not.toBeInTheDocument();
  });

  it('never dims a blocked step — it is the reason the close is unfinished', () => {
    render(<Checklist label="August close" steps={STEPS} />);
    const blocked = screen.getByText('Post depreciation').closest('li');
    expect(blocked?.className).not.toContain('opacity');
  });

  it('renders a real empty state, never a bare "No data" (§11.3)', () => {
    render(<Checklist label="August close" steps={[]} />);
    expect(screen.getByText('Nothing to close yet')).toBeInTheDocument();
    expect(screen.getByText(/will appear here/)).toBeInTheDocument();
  });

  it('shows content-shaped skeletons while loading, never a spinner (§11.4)', () => {
    const { container } = render(<Checklist label="August close" steps={STEPS} loading />);
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);
  });
});
