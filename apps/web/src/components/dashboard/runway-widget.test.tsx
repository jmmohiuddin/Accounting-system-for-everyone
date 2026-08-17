import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { RunwayDto } from '@nfos/shared';
import { makeRunway } from '@/test/dashboard-fixture.js';
import { RunwayWidget } from './runway-widget.js';

function renderWidget(runway: RunwayDto) {
  return render(
    <MemoryRouter>
      <RunwayWidget runway={runway} />
    </MemoryRouter>,
  );
}

describe('RunwayWidget', () => {
  it('renders the runway in months plus average spend', () => {
    renderWidget(
      makeRunway({
        liquidBalance: '100000.00',
        avgMonthlyExpense: '5000.00',
        runwayMonths: '20.0',
      }),
    );
    expect(screen.getByText('20.0 months')).toBeInTheDocument();
    expect(screen.getByText(/৳ 5,000\.00 avg\. monthly spend/)).toBeInTheDocument();
  });

  it('renders one decimal whatever precision the field arrives with (N-06)', () => {
    // The widget used to interpolate the raw field into a template, so a
    // full-precision quotient would have printed as
    // "4.3333333333333333333 months" while the learning layer's tooltip —
    // rendering the SAME field through `formatRatio` — printed "4.3". One
    // figure with two strings is a defect even when only one of them is
    // currently reachable: the single decimal has to be guaranteed where the
    // figure is rendered, not inherited from whatever the DTO mapper
    // happens to round to today.
    renderWidget(makeRunway({ runwayMonths: '4.3333333333333333333' }));
    expect(screen.getByText('4.3 months')).toBeInTheDocument();
  });

  it('shows an honest message instead of a fabricated number when there is no expense history', () => {
    renderWidget(makeRunway({ avgMonthlyExpense: '0.00', runwayMonths: null }));
    // The tooltip renders "not meaningful" here and is right to — two
    // sentences of definition have no room to explain themselves. A widget
    // does, and §11.3 asks the fuller question of an honest empty state:
    // say it cannot be computed AND say when it will be.
    expect(screen.getByText('Not enough history yet')).toBeInTheDocument();
    expect(
      screen.getByText(/Once there are a few months of spending to average/),
    ).toBeInTheDocument();
    // Never a zero, never an infinity, never a manufactured large number.
    // The word "months" still appears — in the sentence explaining WHEN the
    // figure will exist — so the assertion is that no COUNT of months is on
    // screen, which is the thing a founder would act on.
    expect(screen.queryByText(/\d+(\.\d+)? months/)).not.toBeInTheDocument();
  });

  it('leads to the spending the figure was divided by (FR-178)', () => {
    // Runway is money you can spend divided by what you have been spending,
    // so the record of that spending is the evidence behind it. The widget
    // had no drill target at all.
    renderWidget(makeRunway());
    expect(screen.getByRole('link', { name: "See what you've been spending" })).toHaveAttribute(
      'href',
      '/office-expenses',
    );
  });
});
