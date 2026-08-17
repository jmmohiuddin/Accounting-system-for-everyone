import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { AttentionItemDto } from '@nfos/shared';
import { findTier1Terms } from '@/mode';
import { NeedsAttentionWidget } from './needs-attention-widget.js';

function item(overrides: Partial<AttentionItemDto> = {}): AttentionItemDto {
  return {
    id: 'client-overdue',
    kind: 'OVERDUE_FROM_CLIENTS',
    severity: 'ACTION',
    title: '3 bills you sent are past the date they were due',
    whatToDo: 'Chase the oldest first — the breakdown puts them at the top.',
    actionLabel: 'See who owes you',
    actionHref: '/receivables/aging',
    count: 3,
    amount: '50000.00',
    ...overrides,
  };
}

function renderWidget(items: AttentionItemDto[]) {
  return render(
    <MemoryRouter>
      <NeedsAttentionWidget report={{ checkedAt: '2026-08-17T10:00:00.000Z', items }} />
    </MemoryRouter>,
  );
}

describe('NeedsAttentionWidget', () => {
  it('says everything is clear rather than rendering an empty box', () => {
    // An empty panel is ambiguous — it reads equally as "all fine" and as
    // "this thing is broken". The clean state has to say which, or a
    // founder learns to distrust the panel exactly when it is silent.
    renderWidget([]);

    expect(screen.getByText('Nothing is waiting on you')).toBeInTheDocument();
  });

  it('gives every item a link to the screen where the fix is done', () => {
    // FR-176's real requirement. An attention panel that names a problem
    // and leaves the founder to hunt for the screen is a nag: now they are
    // worried AND lost, which is worse than not being told.
    renderWidget([item()]);

    expect(screen.getByRole('link', { name: /See who owes you/ })).toHaveAttribute(
      'href',
      '/receivables/aging',
    );
  });

  it('states what to do, not only what is wrong', () => {
    renderWidget([item()]);

    expect(screen.getByText(/Chase the oldest first/)).toBeInTheDocument();
  });

  it('renders the server’s order untouched', () => {
    // Which problem matters most is a judgement about the business, and it
    // is made once, on the server (principle A6). If this component sorted,
    // two screens showing the same list could disagree about the worst one.
    renderWidget([
      item({ id: 'client-overdue', title: 'Overdue money' }),
      item({
        id: 'integrity',
        kind: 'INTEGRITY_CHECK_FAILED',
        severity: 'CRITICAL',
        title: 'A safety check failed',
        actionHref: '/verification',
        amount: null,
      }),
    ]);

    const titles = screen
      .getAllByRole('listitem')
      .map((li) => within(li).getByText(/^(Overdue money|A safety check failed)$/).textContent);
    expect(titles).toEqual(['Overdue money', 'A safety check failed']);
  });

  it('marks urgency with a word, not with colour alone (D6)', () => {
    // A reader who cannot distinguish the colours, or who printed the page,
    // must still be told which item comes first.
    renderWidget([
      item({ id: 'integrity', severity: 'CRITICAL', amount: null }),
      item({ id: 'client-overdue', severity: 'ACTION' }),
    ]);

    expect(screen.getByText('Urgent')).toBeInTheDocument();
    expect(screen.getByText('To do')).toBeInTheDocument();
  });

  it('never colours a figure by what it says (C-01)', () => {
    // The panel signals urgency; the NUMBER inside it does not. A loss is a
    // fact, not an error, and a founder who sees a red figure has been told
    // they did something wrong when they may simply have bought a van.
    renderWidget([item({ severity: 'CRITICAL' })]);

    const figure = screen.getByText('৳ 50,000.00');
    expect(figure.className).toContain('text-foreground');
    expect(figure.className).not.toMatch(/text-(red|destructive|emerald|amber|green)/);
  });

  it('shows no figure at all for an item that is not about an amount', () => {
    // N-07: `null` is not zero. Rendering "৳ 0.00" beside a failed integrity
    // check would state a monetary fact nobody computed.
    renderWidget([item({ id: 'integrity', amount: null })]);

    expect(screen.queryByText(/৳/)).not.toBeInTheDocument();
  });

  it('formats the amount through the shared money formatter', () => {
    // N-04: Bangladeshi grouping. `50000.00` is `50,000.00`, and a six-digit
    // figure groups as lakh, not as a Western thousand.
    renderWidget([item({ amount: '150000.00' })]);

    expect(screen.getByText('৳ 1,50,000.00')).toBeInTheDocument();
  });

  it('leaks no Tier 1 vocabulary, including from the strings the server sent (V-01)', () => {
    // The dashboard is a Simple-mode surface. This panel is the one place
    // where copy WRITTEN ON THE SERVER lands on it, which makes it the
    // likeliest place for the rule to break — the Verification Report's own
    // prose is written for a different screen and must never be lifted here.
    const { container } = renderWidget([
      item({
        id: 'integrity',
        kind: 'INTEGRITY_CHECK_FAILED',
        severity: 'CRITICAL',
        title: '2 safety checks on your books failed',
        whatToDo:
          'Open the checks and read which one failed and what it means. Until it is resolved, treat every figure and every report in this product as unreliable.',
        actionLabel: 'See what failed',
        actionHref: '/verification',
        amount: null,
      }),
      item(),
    ]);

    expect(findTier1Terms(container.textContent ?? '')).toEqual([]);
  });
});
