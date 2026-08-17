import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Figure } from './figure';
import { formatMoney } from '@/lib/format-money';

describe('Figure — the composed money figure', () => {
  it('reads exactly as formatMoney does, however it is composed (N-03/N-04/N-05)', () => {
    // The point of the assertion: taking the figure apart for typography
    // must not change a single character of what a reader — or a screen
    // reader walking the inline text — actually gets. The composed markup
    // and the plain string are one code path, and this is what keeps them
    // one.
    for (const amount of ['2115465.00', '-429000.00', '0.00', '999.50', '12345678901234.99']) {
      const { container, unmount } = render(<Figure amount={amount} size="display" />);
      expect(container.textContent).toBe(formatMoney(amount));
      unmount();
    }
  });

  it('groups the Bangladeshi way, never the Western way (N-04)', () => {
    const { container } = render(<Figure amount="2115465.00" />);
    expect(container.textContent).toContain('21,15,465');
    expect(container.textContent).not.toContain('2,115,465');
  });

  it('parenthesises a negative and never signs it (N-03)', () => {
    const { container } = render(<Figure amount="-429000.00" size="heading" />);
    expect(container.textContent).toBe('(৳ 4,29,000.00)');
    expect(container.textContent).not.toContain('-');
  });

  it('says "not meaningful" for a figure that cannot be computed (N-07)', () => {
    render(<Figure amount={null} size="display" />);
    const figure = screen.getByText('not meaningful');
    // Never a zero, a dash, an infinity or a blank — each of those is a
    // value a reader will act on.
    expect(figure.textContent).not.toMatch(/^[0—–-]|∞|^$/);
    // It keeps the figure's SIZE and gives up only the weight. Shrinking it
    // or italicising it would read as an apology; it is the answer.
    expect(figure.className).toContain('text-3xl');
    expect(figure.className).toContain('font-normal');
    expect(figure.className).not.toContain('italic');
  });

  it('never colours a figure by its sign (C-01)', () => {
    // The single rule in the design system worth more than any visual it
    // would buy. A loss is a fact, not an error.
    const { container: loss } = render(<Figure amount="-429000.00" size="display" />);
    const { container: profit } = render(<Figure amount="429000.00" size="display" />);
    const strip = (html: string) => html.replace(/\(|\)/g, '');
    expect(strip(loss.innerHTML)).toBe(strip(profit.innerHTML));
    expect(loss.innerHTML).not.toMatch(/text-(red|green|destructive|success|warning)/);
  });

  it('carries tabular and lining figures on every size (N-01)', () => {
    for (const size of ['display', 'heading', 'body'] as const) {
      const { container, unmount } = render(<Figure amount="1000.00" size={size} />);
      const root = container.firstElementChild as HTMLElement;
      expect(root.className).toContain('tabular-nums');
      expect(root.className).toContain('lining-nums');
      unmount();
    }
  });

  it('splits the figure optically at display and heading size, and not at body size', () => {
    // The discipline, asserted: at 14px the paisa would land at 11px, which
    // is below Caption, to buy an alignment a right-aligned tabular column
    // already has.
    const { container: display } = render(<Figure amount="1000.00" size="display" />);
    expect(display.innerHTML).toContain('text-[0.8em]');
    expect(display.innerHTML).toContain('text-[0.72em]');

    // …and body size emits no spans at all, rather than spans whose classes
    // happen to be empty. That is what makes it a drop-in for a call site
    // currently rendering `formatMoney(...)` as text: one node, same
    // characters, so a `getByText` in somebody else's test still matches.
    const { container: body } = render(<Figure amount="1000.00" size="body" />);
    const root = body.firstElementChild as HTMLElement;
    expect(root.children).toHaveLength(0);
    expect(root.textContent).toBe(formatMoney('1000.00'));
  });

  it('subordinates the currency mark optically and never by contrast', () => {
    // A dimmed taka sign is a real character made harder to read to make a
    // layout look tidier. Size and weight only.
    const { container } = render(<Figure amount="1000.00" size="display" />);
    expect(container.innerHTML).not.toMatch(/muted-foreground|opacity-/);
  });

  it('drops the mark where the column header carries it (N-05)', () => {
    const { container } = render(<Figure amount="1000.00" showCurrency={false} />);
    expect(container.textContent).toBe('1,000.00');
    expect(container.textContent).not.toContain('৳');
  });
});
