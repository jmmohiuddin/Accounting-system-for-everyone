import { describe, expect, it } from 'vitest';
import { RECORD_ROUTE, buildBottomTabs, buildNavGroups, buildRecordItem } from './navigation.js';
import { containsTier1Term } from './tier1-terms.js';

function labels(mode: 'SIMPLE' | 'ACCOUNTING') {
  return buildNavGroups(mode).flatMap((g) => [g.label, ...g.links.map((l) => l.label)]);
}

function routes(mode: 'SIMPLE' | 'ACCOUNTING') {
  return buildNavGroups(mode).flatMap((g) => g.links.map((l) => l.to));
}

describe('navigation (V-01a)', () => {
  it('has no Tier 1 term in any Simple-mode label — group headings included', () => {
    const offenders = labels('SIMPLE').filter((label) => containsTier1Term(label));
    expect(offenders).toEqual([]);
  });

  it('relabels the destinations the dictionary covers', () => {
    expect(labels('SIMPLE')).toContain('Where you keep money');
    expect(labels('SIMPLE')).toContain('Bank matching');
    expect(labels('SIMPLE')).toContain('Equipment');
    expect(labels('SIMPLE')).toContain('Money');

    expect(labels('ACCOUNTING')).toContain('Money locations');
    expect(labels('ACCOUNTING')).toContain('Reconciliation');
    expect(labels('ACCOUNTING')).toContain('Assets');
    expect(labels('ACCOUNTING')).toContain('Ledger');
  });

  it('drops Accounting-only destinations from the Simple nav entirely', () => {
    expect(routes('SIMPLE')).not.toContain('/journal');
    expect(routes('SIMPLE')).not.toContain('/chart-of-accounts');
    expect(routes('ACCOUNTING')).toContain('/journal');
    expect(routes('ACCOUNTING')).toContain('/chart-of-accounts');
  });

  it('M-03: every Simple destination is also an Accounting destination', () => {
    for (const route of routes('SIMPLE')) {
      expect(routes('ACCOUNTING')).toContain(route);
    }
  });

  it('M-05: a screen present in both modes is the same route in both', () => {
    const simple = new Map(buildNavGroups('SIMPLE').flatMap((g) => g.links.map((l) => [l.to, l])));
    const accounting = new Map(
      buildNavGroups('ACCOUNTING').flatMap((g) => g.links.map((l) => [l.to, l])),
    );
    for (const [route, link] of simple) {
      // Same URL, same icon, only the wording moves.
      expect(accounting.get(route)?.icon).toBe(link.icon);
    }
  });

  it('never emits an empty group or a duplicate route', () => {
    for (const mode of ['SIMPLE', 'ACCOUNTING'] as const) {
      const groups = buildNavGroups(mode);
      expect(groups.every((g) => g.links.length > 0)).toBe(true);
      expect(new Set(routes(mode)).size).toBe(routes(mode).length);
    }
  });
});

/**
 * The model described where to *look at* records and never named the action
 * that creates one, so §6.3's header Record button and §15's Record tab had
 * nothing to read. Two pieces of chrome answering "where does recording
 * start?" separately is how they end up pointing at different screens.
 */
describe('the Record destination', () => {
  it('exists in both modes and is never absent, unlike a sidebar link', () => {
    for (const mode of ['SIMPLE', 'ACCOUNTING'] as const) {
      const item = buildRecordItem(mode);
      expect(item.to).toBe(RECORD_ROUTE);
      expect(item.label).toBeTruthy();
    }
  });

  it('is named for the reader in each mode — V-01 on a primary action', () => {
    expect(buildRecordItem('SIMPLE').label).toBe('Record');
    expect(buildRecordItem('ACCOUNTING').label).toBe('New entry');
    expect(containsTier1Term(buildRecordItem('SIMPLE').label)).toBe(false);
  });

  it('is M-05: one route, two labels — the URL does not fork per mode', () => {
    expect(buildRecordItem('SIMPLE').to).toBe(buildRecordItem('ACCOUNTING').to);
  });

  it('is not also a sidebar link — one affordance, not three', () => {
    for (const mode of ['SIMPLE', 'ACCOUNTING'] as const) {
      expect(routes(mode)).not.toContain(RECORD_ROUTE);
    }
  });
});

/**
 * §15 mobile: "Bottom tab bar: Dashboard · Record · Reports · More." More
 * is not modelled here — it opens the sidebar sheet and is therefore a
 * button the shell owns, not a destination.
 */
describe('the mobile bottom tab bar (§15)', () => {
  it('is Dashboard · Record · Reports, in that order, in both modes', () => {
    for (const mode of ['SIMPLE', 'ACCOUNTING'] as const) {
      expect(buildBottomTabs(mode).map((tab) => tab.to)).toEqual(['/', RECORD_ROUTE, '/reports']);
    }
  });

  it('reuses the sidebar labels rather than restating them', () => {
    // Not a tautology: it is asserting that the two navs read from one
    // model, so a label edited for the sidebar cannot drift from the tab
    // sitting under it.
    const sidebarLabels = new Map(
      buildNavGroups('SIMPLE').flatMap((g) => g.links.map((l) => [l.to, l.label])),
    );
    for (const tab of buildBottomTabs('SIMPLE')) {
      if (tab.to === RECORD_ROUTE) continue;
      expect(tab.label).toBe(sidebarLabels.get(tab.to));
    }
  });

  it('has no Tier 1 term in any Simple-mode tab label', () => {
    const offenders = buildBottomTabs('SIMPLE')
      .map((tab) => tab.label)
      .filter((label) => containsTier1Term(label));
    expect(offenders).toEqual([]);
  });

  it('keeps Dashboard an exact-match tab, so every screen does not light it up', () => {
    expect(buildBottomTabs('SIMPLE')[0]?.end).toBe(true);
  });
});
