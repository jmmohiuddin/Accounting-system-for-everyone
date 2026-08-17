import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { StatementFigureDto } from '@nfos/shared';
import { StatementTable, type StatementRow } from './statement-table.js';
import { StatementModeProvider } from './statement-mode.js';

/**
 * The rules under test here are the ones that are easy to get wrong and
 * expensive to get wrong: the N-03 / N-03a split between a parenthesised
 * balance and a signed change, the double rule that tells an accountant a
 * figure is final, and the table semantics a screen-reader user depends on.
 */

/** Mirrors what the backend ships: `display` already carries the
 * parentheses convention, `value` stays plain and signed. */
function figure(
  value: string,
  comparativeValue: string | null = null,
  variance: string | null = null,
): StatementFigureDto {
  const bracket = (v: string) => (v.startsWith('-') ? `(${v.slice(1)})` : v);
  return {
    value,
    display: bracket(value),
    comparativeValue,
    comparativeDisplay: comparativeValue === null ? null : bracket(comparativeValue),
    variance,
    varianceDisplay: variance === null ? null : bracket(variance),
  };
}

function renderTable(
  rows: StatementRow[],
  props: Partial<Parameters<typeof StatementTable>[0]> = {},
) {
  return render(
    <MemoryRouter>
      <StatementTable
        caption="Balance Sheet as at 30 Sep 2026"
        summary="Sections, then lines, then totals."
        amountLabel="30 Sep 2026"
        rows={rows}
        {...props}
      />
    </MemoryRouter>,
  );
}

describe('StatementTable — figures', () => {
  it('renders the API display string verbatim, with currency typography only', () => {
    renderTable([
      { key: 'a', kind: 'line', label: 'Bank, bKash and cash', figure: figure('470500.00') },
    ]);

    expect(screen.getByText('৳ 4,70,500.00')).toBeInTheDocument();
  });

  it('N-03: a negative BALANCE is parenthesised, never signed', () => {
    renderTable([
      { key: 'a', kind: 'line', label: 'Written off so far', figure: figure('-429000.00') },
    ]);

    expect(screen.getByText('(৳ 4,29,000.00)')).toBeInTheDocument();
    expect(screen.queryByText('-৳ 4,29,000.00')).not.toBeInTheDocument();
  });

  it('N-03a: the change column is SIGNED while the balance columns stay parenthesised', () => {
    // Same row, three columns: a negative current balance, a negative
    // comparative balance, and a decrease between them. Two conventions,
    // deliberately, in one row — a parenthesised change would read as a
    // negative balance rather than as a decrease.
    renderTable(
      [
        {
          key: 'a',
          kind: 'line',
          label: 'Money you owe suppliers',
          figure: figure('-226000.00', '-310000.00', '84000.00'),
        },
        {
          key: 'b',
          kind: 'line',
          label: 'Loan — due later',
          figure: figure('380000.00', '440000.00', '-60000.00'),
        },
      ],
      { comparativeLabel: '30 Jun 2026' },
    );

    // Balances: parentheses.
    expect(screen.getByText('(৳ 2,26,000.00)')).toBeInTheDocument();
    expect(screen.getByText('(৳ 3,10,000.00)')).toBeInTheDocument();

    // Changes: explicit signs, both directions, no parentheses anywhere.
    expect(screen.getByText('+৳ 84,000.00')).toBeInTheDocument();
    expect(screen.getByText('-৳ 60,000.00')).toBeInTheDocument();
    expect(screen.queryByText('(৳ 84,000.00)')).not.toBeInTheDocument();
    expect(screen.queryByText('(৳ 60,000.00)')).not.toBeInTheDocument();
  });

  it('N-07: a comparative the backend could not supply says "not meaningful", never zero', () => {
    renderTable([{ key: 'a', kind: 'line', label: 'Stock', figure: figure('712000.00') }], {
      comparativeLabel: '30 Jun 2026',
    });

    expect(screen.getAllByText('not meaningful')).toHaveLength(2); // comparative + change
    expect(screen.queryByText('৳ 0.00')).not.toBeInTheDocument();
  });

  it('C-01: no figure carries a colour class chosen by its sign', () => {
    renderTable([
      { key: 'a', kind: 'line', label: 'Profit', figure: figure('62400.00') },
      { key: 'b', kind: 'line', label: 'Loss', figure: figure('-62400.00') },
    ]);

    const profit = screen.getByText('৳ 62,400.00').closest('td');
    const loss = screen.getByText('(৳ 62,400.00)').closest('td');
    expect(profit?.className).toBe(loss?.className);
  });
});

describe('StatementTable — structure', () => {
  it('T-04: a grand total carries the double rule and a subtotal does not', () => {
    const { container } = renderTable([
      { key: 'sub', kind: 'subtotal', label: 'Due within a year', figure: figure('1328965.00') },
      { key: 'tot', kind: 'total', label: 'Total', figure: figure('2115465.00') },
    ]);

    const subtotalCells = container.querySelectorAll('tr.statement-row-subtotal > *');
    const totalCells = container.querySelectorAll('tr.statement-row-total > *');

    expect(subtotalCells.length).toBeGreaterThan(0);
    for (const cell of subtotalCells) {
      expect(cell.className).toContain('statement-rule-subtotal');
      expect(cell.className).not.toContain('border-bottom-style:double');
    }
    for (const cell of totalCells) {
      expect(cell.className).toContain('statement-rule-total');
      expect(cell.className).toContain('[border-bottom-style:double]');
      expect(cell.className).toContain('border-b-4');
    }
  });

  it('T-06: an indented row is offset 22px past the cell padding', () => {
    renderTable([
      { key: 'cost', kind: 'line', label: 'Equipment, at cost', figure: figure('1215500.00') },
      {
        key: 'contra',
        kind: 'line',
        label: 'Written off so far',
        indent: true,
        figure: figure('-429000.00'),
      },
    ]);

    expect(screen.getByText('Equipment, at cost').className).not.toContain(
      'pl-[calc(0.5rem+22px)]',
    );
    expect(screen.getByText('Written off so far').className).toContain('pl-[calc(0.5rem+22px)]');
  });

  it('T-05: a section header fills with --muted and spans every column', () => {
    const { container } = renderTable(
      [
        { key: 's', kind: 'section', label: 'What you own' },
        { key: 'a', kind: 'line', label: 'Stock', figure: figure('712000.00') },
      ],
      { comparativeLabel: '30 Jun 2026' },
    );

    const section = container.querySelector('tr.statement-row-section > th') as HTMLElement;
    expect(section).toHaveAttribute('scope', 'colgroup');
    // 1 label + amount + comparative + change
    expect(section).toHaveAttribute('colspan', '4');
    expect(section.className).toContain('bg-muted');
  });

  it('T-03: no zebra striping and no vertical rules', () => {
    const { container } = renderTable([
      { key: 'a', kind: 'line', label: 'One', figure: figure('1.00') },
      { key: 'b', kind: 'line', label: 'Two', figure: figure('2.00') },
    ]);

    for (const cell of container.querySelectorAll('tbody th, tbody td')) {
      expect(cell.className).not.toMatch(/\bodd:|\beven:|border-l|border-r/);
    }
  });

  it('T-07 / D3: every figure cell is a keyboard-reachable link, including subtotals', () => {
    renderTable([
      {
        key: 'a',
        kind: 'line',
        label: 'Stock',
        figure: figure('712000.00'),
        drillTo: '/chart-of-accounts/1300',
      },
      {
        key: 'b',
        kind: 'subtotal',
        label: 'Due within a year',
        figure: figure('1328965.00'),
        drillTo: '/reports/trial-balance?asOf=2026-09-30',
      },
    ]);

    expect(screen.getByText('৳ 7,12,000.00').closest('a')).toHaveAttribute(
      'href',
      '/chart-of-accounts/1300',
    );
    // FR-158: a subtotal is traceable too — tracing only the leaves is not
    // "every number is traceable".
    expect(screen.getByText('৳ 13,28,965.00').closest('a')).toHaveAttribute(
      'href',
      '/reports/trial-balance?asOf=2026-09-30',
    );
  });

  it('T-07: a change column does not borrow the balance’s drill-through', () => {
    // The entries behind a MOVEMENT are the ones dated between the two
    // columns — a different set from the entries behind either balance. A
    // change cell that linked to `drillTo` would show the reader the wrong
    // entries, which is worse than showing them none.
    renderTable(
      [
        {
          key: 'a',
          kind: 'line',
          label: 'Stock',
          figure: figure('712000.00', '685000.00', '27000.00'),
          drillTo: '/chart-of-accounts/1300',
        },
      ],
      { comparativeLabel: '30 Jun 2026' },
    );

    expect(screen.getByText('+৳ 27,000.00').closest('a')).toBeNull();
  });

  it('T-07: a change column IS a drill-through target where the page can name the movement', () => {
    renderTable(
      [
        {
          key: 'a',
          kind: 'line',
          label: 'Stock',
          figure: figure('712000.00', '685000.00', '27000.00'),
          drillTo: '/chart-of-accounts/1300',
          varianceDrillTo: '/journal?accountId=1300&from=2026-07-01&to=2026-09-30',
        },
      ],
      { comparativeLabel: '30 Jun 2026' },
    );

    expect(screen.getByText('+৳ 27,000.00').closest('a')).toHaveAttribute(
      'href',
      '/journal?accountId=1300&from=2026-07-01&to=2026-09-30',
    );
    // …and the balance columns still point at the account, not the movement.
    expect(screen.getByText('৳ 7,12,000.00').closest('a')).toHaveAttribute(
      'href',
      '/chart-of-accounts/1300',
    );
  });

  it('A-06: real table semantics — a caption with the summary, and scoped headers', () => {
    const { container } = renderTable([
      { key: 's', kind: 'section', label: 'What you own' },
      { key: 'a', kind: 'line', label: 'Stock', figure: figure('712000.00') },
    ]);

    const caption = container.querySelector('caption') as HTMLElement;
    expect(caption).toHaveTextContent('Balance Sheet as at 30 Sep 2026');
    expect(caption).toHaveTextContent('Sections, then lines, then totals.');

    const head = container.querySelector('thead th') as HTMLElement;
    expect(head).toHaveAttribute('scope', 'col');
    expect(screen.getByText('Stock')).toHaveAttribute('scope', 'row');
  });

  it('§7.2: the comparative sits to the right of the current period, and the change comes last', () => {
    const { container } = renderTable([], { comparativeLabel: '30 Jun 2026' });
    const headers = [...container.querySelectorAll('thead th')].map((th) => th.textContent);
    expect(headers).toEqual(['', '30 Sep 2026', '30 Jun 2026', 'Change']);
  });

  it('R-01: the table scrolls rather than shrinking, and the first column is frozen', () => {
    const { container } = renderTable([
      { key: 'a', kind: 'line', label: 'Stock', figure: figure('712000.00') },
    ]);

    expect(container.querySelector('.statement-scroll')?.className).toContain('overflow-x-auto');
    expect(container.querySelector('table')?.className).toContain('min-w-[640px]');
    expect(screen.getByText('Stock').className).toContain('sticky left-0');
  });
});

describe('StatementTable — the mode seam', () => {
  it('hides account codes in Simple mode and shows them in Accounting mode (§2.1)', () => {
    const row: StatementRow = {
      key: 'a',
      kind: 'line',
      label: 'Money customers owe you',
      accountCode: '1200',
      figure: figure('146465.00'),
    };

    const simple = render(
      <MemoryRouter>
        <StatementModeProvider mode="SIMPLE">
          <StatementTable caption="c" amountLabel="30 Sep 2026" rows={[row]} />
        </StatementModeProvider>
      </MemoryRouter>,
    );
    // V-01b: absent from the DOM, not dimmed.
    expect(simple.queryByText('1200')).not.toBeInTheDocument();
    simple.unmount();

    const accounting = render(
      <MemoryRouter>
        <StatementModeProvider mode="ACCOUNTING">
          <StatementTable caption="c" amountLabel="30 Sep 2026" rows={[row]} />
        </StatementModeProvider>
      </MemoryRouter>,
    );
    expect(accounting.getByText('1200')).toBeInTheDocument();
  });

  it('renders the SAME figure in both modes (D4 / M-02 / RS-08)', () => {
    const row: StatementRow = {
      key: 'a',
      kind: 'line',
      label: 'Stock',
      figure: figure('712000.00'),
    };

    const simple = render(
      <MemoryRouter>
        <StatementModeProvider mode="SIMPLE">
          <StatementTable caption="c" amountLabel="30 Sep 2026" rows={[row]} />
        </StatementModeProvider>
      </MemoryRouter>,
    );
    const simpleFigure = within(simple.container).getByText('৳ 7,12,000.00').textContent;
    simple.unmount();

    const accounting = render(
      <MemoryRouter>
        <StatementModeProvider mode="ACCOUNTING">
          <StatementTable caption="c" amountLabel="30 Sep 2026" rows={[row]} />
        </StatementModeProvider>
      </MemoryRouter>,
    );
    expect(within(accounting.container).getByText('৳ 7,12,000.00').textContent).toBe(simpleFigure);
  });
});

/**
 * §6.4 requires every component to ship `loading · error · empty ·
 * read-only`. A statement table had none of them, which meant every page
 * that used one had to decide for itself whether "no rows" was a failure,
 * an empty report or a filter — and they decided differently.
 */
describe('StatementTable — the §6.4 states', () => {
  it('loading: announces busy and keeps the columns visible', () => {
    const { container } = renderTable([], { loading: true });

    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    // The shape of what is coming, not a spinner over a blank area.
    expect(container.querySelectorAll('tbody tr').length).toBeGreaterThan(0);
    expect(container.querySelector('thead th')).not.toBeNull();
  });

  it('error: renders inline and is announced, never swallowed into an empty table', () => {
    renderTable([{ key: 'a', kind: 'line', label: 'Stock', figure: figure('712000.00') }], {
      error: 'This report could not be loaded. Check your connection and try again.',
    });

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('This report could not be loaded.');
    // A failure is never presented as a loaded statement.
    expect(screen.queryByText('৳ 7,12,000.00')).not.toBeInTheDocument();
  });

  it('error: the message is programmatically tied to the table it describes (A-11)', () => {
    const { container } = renderTable([], { error: 'Could not load.' });

    const table = container.querySelector('table') as HTMLElement;
    const describedBy = table.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(container.querySelector(`#${CSS.escape(describedBy!)}`)).toHaveTextContent(
      'Could not load.',
    );
  });

  it('empty: says so in the table rather than rendering a headed table with no rows', () => {
    renderTable([], { empty: 'No accounts match these filters.' });

    expect(screen.getByText('No accounts match these filters.')).toBeInTheDocument();
    // The columns stay: a reader who filtered a statement down to nothing
    // needs to see that the statement is still there.
    expect(screen.getByText('30 Sep 2026')).toBeInTheDocument();
  });

  it('read-only: announced, at full contrast, and still traceable', () => {
    const { container } = renderTable(
      [
        {
          key: 'a',
          kind: 'line',
          label: 'Stock',
          figure: figure('712000.00'),
          drillTo: '/chart-of-accounts/1300',
        },
      ],
      { readOnly: true },
    );

    expect(container.querySelector('table')).toHaveAttribute('aria-readonly', 'true');
    // §6.4: read-only is NOT disabled — nothing is dimmed…
    expect(container.querySelector('table')?.className).not.toMatch(/opacity-/);
    // …and "changing this is not yours to do" never meant "you may not look
    // at what is behind it".
    expect(screen.getByText('৳ 7,12,000.00').closest('a')).toHaveAttribute(
      'href',
      '/chart-of-accounts/1300',
    );
  });
});

describe('StatementTable — plain money columns (Trial Balance)', () => {
  it('renders bare MoneyStrings in as many columns as it is given', () => {
    renderTable(
      [
        {
          key: 'a',
          kind: 'line',
          label: 'Bank Account(s)',
          moneyValues: ['500000.00', '0.00'],
        },
        { key: 'tot', kind: 'total', label: 'Total', moneyValues: ['500000.00', '500000.00'] },
      ],
      { moneyColumnLabels: ['Debit', 'Credit'], rowHeaderLabel: 'Account' },
    );

    expect(screen.getAllByText('৳ 5,00,000.00')).toHaveLength(3);
    expect(screen.getAllByText('৳ 0.00')).toHaveLength(1);
  });
});
