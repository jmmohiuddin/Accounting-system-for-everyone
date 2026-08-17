import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TabPanel, Tabs } from './tabs';

const ITEMS = [
  { value: 'overview', label: 'Overview' },
  { value: 'ledger', label: 'Ledger' },
  { value: 'layers', label: 'Cost layers' },
];

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Tabs', () => {
  it('renders a tablist with a tab per item and exactly one selected', () => {
    render(<Tabs label="Product views" items={ITEMS} value="ledger" onValueChange={vi.fn()} />);

    expect(screen.getByRole('tablist', { name: 'Product views' })).toBeInTheDocument();
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(3);
    expect(tabs.filter((tab) => tab.getAttribute('aria-selected') === 'true')).toHaveLength(1);
    expect(screen.getByRole('tab', { name: 'Ledger' })).toHaveAttribute('aria-selected', 'true');
  });

  it('is one tab stop, and Arrow/Home/End move and select', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <Tabs label="Product views" items={ITEMS} value="overview" onValueChange={onValueChange} />,
    );

    const [overview, ledger] = screen.getAllByRole('tab');
    expect(overview).toHaveAttribute('tabindex', '0');
    expect(ledger).toHaveAttribute('tabindex', '-1');

    await user.tab();
    expect(overview).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(onValueChange).toHaveBeenLastCalledWith('ledger');
    expect(ledger).toHaveFocus();

    await user.keyboard('{End}');
    expect(onValueChange).toHaveBeenLastCalledWith('layers');

    await user.keyboard('{Home}');
    expect(onValueChange).toHaveBeenLastCalledWith('overview');

    await user.keyboard('{ArrowLeft}');
    expect(onValueChange).toHaveBeenLastCalledWith('layers');
  });

  it('skips a disabled tab and renders its reason instead of hiding it in a title (A-05)', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <Tabs
        label="Product views"
        items={[
          ITEMS[0]!,
          { ...ITEMS[1]!, disabled: true, disabledReason: 'nothing posted yet' },
          ITEMS[2]!,
        ]}
        value="overview"
        onValueChange={onValueChange}
      />,
    );

    const ledger = screen.getByRole('tab', { name: /Ledger/ });
    expect(ledger).toBeDisabled();
    // The reason is on screen for everyone, not only for a mouse hovering.
    expect(ledger).toHaveTextContent('nothing posted yet');
    expect(ledger).not.toHaveAttribute('title');

    await user.tab();
    await user.keyboard('{ArrowRight}');
    expect(onValueChange).toHaveBeenLastCalledWith('layers');
  });

  it('keeps every panel in the DOM and hides the inactive ones with `hidden`', () => {
    render(
      <Tabs label="Product views" items={ITEMS} value="overview" onValueChange={vi.fn()}>
        <TabPanel value="overview">Overview content</TabPanel>
        <TabPanel value="ledger">Ledger content</TabPanel>
      </Tabs>,
    );

    // `aria-controls` must never point at an element that is not there.
    const active = screen.getByRole('tabpanel');
    expect(active).toHaveTextContent('Overview content');
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute(
      'aria-controls',
      active.id,
    );

    const hiddenPanel = screen.getByText('Ledger content').closest('[role="tabpanel"]');
    expect(hiddenPanel).toBeInTheDocument();
    expect(hiddenPanel).toHaveAttribute('hidden');
  });

  it('stays one row: the tablist never wraps', () => {
    render(<Tabs label="Product views" items={ITEMS} value="overview" onValueChange={vi.fn()} />);
    const tablist = screen.getByRole('tablist');
    expect(tablist.className).toContain('flex-nowrap');
    expect(tablist.className).not.toContain('flex-wrap');
    expect(tablist.className).toContain('overflow-x-auto');
  });

  it('refuses to nest quietly — a nested Tabs is reported in development', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(
      <Tabs label="Outer" items={ITEMS} value="overview" onValueChange={vi.fn()}>
        <TabPanel value="overview">
          <Tabs label="Inner" items={ITEMS} value="overview" onValueChange={vi.fn()} />
        </TabPanel>
      </Tabs>,
    );

    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('never nested'));
  });

  it('renders a real empty state when there are no sub-views (§11.3)', () => {
    render(<Tabs label="Product views" items={[]} value="" onValueChange={vi.fn()} />);
    expect(screen.getByText('No sub-views for this record')).toBeInTheDocument();
    expect(screen.getByText(/will appear here/)).toBeInTheDocument();
  });

  it('has no read-only state — switching sub-views is reading, not editing (§6.4)', () => {
    // Documented, deliberate omission: `readOnly` is not part of TabsProps,
    // so a caller cannot accidentally lock a Viewer out of a view they are
    // entitled to read. "Not right now" for one view is `disabled` instead.
    render(
      <Tabs
        label="Product views"
        items={[ITEMS[0]!, { ...ITEMS[1]!, disabled: true }]}
        value="overview"
        onValueChange={vi.fn()}
      />,
    );
    const tablist = screen.getByRole('tablist');
    expect(tablist).not.toHaveAttribute('aria-readonly');
    expect(screen.getByRole('tab', { name: 'Ledger' })).toBeDisabled();
  });

  it('dims the whole strip only when the strip itself is disabled', () => {
    render(
      <Tabs
        label="Product views"
        items={ITEMS}
        value="overview"
        onValueChange={vi.fn()}
        disabled
      />,
    );
    expect(screen.getByRole('tablist').className).toContain('opacity-50');
  });
});
