import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { findTier1Violations } from '@/mode';
import { HowToReadThis } from './how-to-read-this.js';

describe('HowToReadThis', () => {
  it('is closed by default — the reader came for the report, not for advice', () => {
    render(<HowToReadThis report="money-owed-to-you" />);

    const trigger = screen.getByRole('button', { name: /How to read this/ });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: /How to read this/ })).toBeVisible();
    expect(screen.getByText(/Read the oldest column first/)).not.toBeVisible();
  });

  it('opens on tap and on the keyboard', async () => {
    const user = userEvent.setup();
    render(<HowToReadThis report="money-owed-to-you" />);

    const trigger = screen.getByRole('button', { name: /How to read this/ });
    await user.click(trigger);

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/Read the oldest column first/)).toBeVisible();

    await user.keyboard('{Enter}');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('keeps one stable region rather than swapping it in and out', async () => {
    const user = userEvent.setup();
    render(<HowToReadThis report="trial-balance" />);

    const trigger = screen.getByRole('button', { name: /How to read this/ });
    const regionId = trigger.getAttribute('aria-controls');
    expect(regionId).toBeTruthy();
    expect(document.getElementById(regionId!)).not.toBeNull();

    await user.click(trigger);
    expect(document.getElementById(regionId!)).not.toBeNull();
  });

  it('tells the reader what to DO, not what the report means (FR-185)', async () => {
    const user = userEvent.setup();
    render(<HowToReadThis report="money-owed-to-you" />);

    await user.click(screen.getByRole('button', { name: /How to read this/ }));

    // The §14 example, in this product's own words: a condition, and what it
    // means for the business — not a definition of the figure.
    expect(
      screen.getByText(
        /If it is growing while your sales are flat, your customers are paying you more slowly/,
      ),
    ).toBeVisible();
  });

  it('carries no Tier 1 vocabulary, open or closed (V-01)', async () => {
    const user = userEvent.setup();
    const { container } = render(<HowToReadThis report="trial-balance" />);

    expect(findTier1Violations(container)).toEqual([]);
    await user.click(screen.getByRole('button', { name: /How to read this/ }));
    expect(findTier1Violations(container)).toEqual([]);
  });

  it('renders nothing for a report with no guidance written yet', () => {
    const { container } = render(<HowToReadThis report="not-a-report" />);

    expect(container).toBeEmptyDOMElement();
  });
});
