import {
  ArrowLeftRight,
  Banknote,
  BookOpen,
  BookOpenText,
  Briefcase,
  CalendarClock,
  CalendarDays,
  CheckSquare,
  Clock,
  Columns2,
  FileSpreadsheet,
  FileText,
  Gauge,
  HandCoins,
  Landmark,
  LayoutDashboard,
  ListChecks,
  ListTree,
  Lock,
  Package,
  PiggyBank,
  PlusCircle,
  Receipt,
  ReceiptText,
  Repeat,
  Paperclip,
  ShieldCheck,
  Tag,
  Truck,
  Upload,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { type Mode } from './mode-context.js';

/**
 * Document 8 V-01a — **navigation is part of the interface.**
 *
 * > "A sidebar that reads 'Chart of accounts · Journal · General ledger ·
 * > Trial balance' in Simple mode has broken V-01 on every screen at once,
 * > regardless of what the screens themselves say."
 *
 * That is why the nav is a mode-aware model rather than a constant list.
 * Two things happen per mode:
 *
 * 1. **Labels change** to the §13.2 dictionary wording. A group heading
 *    counts — "Ledger" is a Tier 1 term and it was sitting above four links
 *    on every screen in the product.
 * 2. **Accounting-only destinations are absent**, not dimmed. `label: null`
 *    means the link is not built at all, so it never reaches the DOM — V-01b,
 *    because a dimmed or `sr-only` link is still tabbable, still announced
 *    and still copied.
 *
 * ── What "absent" does and does not mean (M-03) ────────────────────────
 *
 * M-03 forbids Accounting-only *data*, not Accounting-only *routes*, and the
 * two hidden destinations both have a Simple-mode surface for the same
 * records:
 *
 * - `/journal` — the same postings appear on **Timeline**, which the spec
 *   already renders in plain language. §2.1 puts ledger surfaces in the
 *   "hidden in Simple mode" column and §2.1 again says Simple mode creates
 *   entries through named business actions, never a manual multi-line entry.
 * - `/chart-of-accounts` — DD-01 decides this outright: "Categories only.
 *   The underlying account is visible on tap in the learning layer." The page
 *   leads with account codes, which Tier 1 bans outright.
 *
 * Both routes stay mounted and reachable (M-05: one route per screen across
 * modes). Nothing is deleted; one door is unmarked.
 */
export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
}

export interface NavGroup {
  /** Stable across modes, so React reconciles rather than remounts. */
  key: string;
  /** Empty string renders no heading. */
  label: string;
  links: NavItem[];
}

/** A label that is the same in both modes, or one that differs, or one that
 * is absent in a mode (`null`). */
type ModalLabel = string | { SIMPLE: string | null; ACCOUNTING: string | null };

interface NavItemDef {
  to: string;
  icon: LucideIcon;
  end?: boolean;
  label: ModalLabel;
}

interface NavGroupDef {
  key: string;
  label: ModalLabel;
  links: NavItemDef[];
}

function resolve(label: ModalLabel, mode: Mode): string | null {
  return typeof label === 'string' ? label : label[mode];
}

/**
 * Every label below is either unchanged (no dictionary row, no Tier 1 term —
 * §13.3 is explicit that mechanically paraphrasing the whole dictionary is
 * worse than leaving a clear word alone) or taken from §13.2.
 */
const NAV_MODEL: readonly NavGroupDef[] = [
  {
    key: 'home',
    label: '',
    links: [{ to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true }],
  },
  {
    key: 'money',
    // "Ledger" is Tier 1. In Simple mode the group is what its links have in
    // common for the reader who is in that mode: money.
    label: { SIMPLE: 'Money', ACCOUNTING: 'Ledger' },
    links: [
      // Tier 1 in its own name; §2.1 hides ledger surfaces in Simple mode.
      { to: '/journal', label: { SIMPLE: null, ACCOUNTING: 'Journal' }, icon: BookOpen },
      // DD-01 — categories only in Simple mode, and this page is codes-first.
      {
        to: '/chart-of-accounts',
        label: { SIMPLE: null, ACCOUNTING: 'Chart of Accounts' },
        icon: ListTree,
      },
      // Tier 1 in its own name; §2.1 hides ledger surfaces in Simple mode,
      // and the route itself is refused at the boundary (see
      // ACCOUNTING_ONLY_ROUTES).
      {
        to: '/reports/general-ledger',
        label: { SIMPLE: null, ACCOUNTING: 'General Ledger' },
        icon: BookOpenText,
      },
      // §13.2: "Where you keep money" / "Money locations" — never "Bank accounts".
      {
        to: '/money-accounts',
        label: { SIMPLE: 'Where you keep money', ACCOUNTING: 'Money locations' },
        icon: Wallet,
      },
      // §13.2: "Bank matching" / "Reconciliation".
      {
        to: '/reconciliation',
        label: { SIMPLE: 'Bank matching', ACCOUNTING: 'Reconciliation' },
        icon: CheckSquare,
      },
    ],
  },
  {
    key: 'business',
    label: 'Business',
    links: [
      { to: '/clients', label: 'Clients', icon: Users },
      // §13.2 keeps "Invoice" and "Bill" in BOTH modes — they are the words
      // a business owner already uses for the documents they send and
      // receive, and Tier 1 covers the accounting machinery behind them,
      // not the paperwork itself.
      { to: '/invoices', label: 'Invoices', icon: FileSpreadsheet },
      {
        to: '/receivables/aging',
        label: { SIMPLE: 'Who owes you', ACCOUNTING: 'AR Aging' },
        icon: HandCoins,
      },
      { to: '/vendors', label: 'Vendors', icon: Truck },
      { to: '/bills', label: 'Bills', icon: ReceiptText },
      {
        to: '/payables/aging',
        label: { SIMPLE: 'Who you owe', ACCOUNTING: 'AP Aging' },
        icon: CalendarClock,
      },
      // FR-86. The forward-looking twin of AP aging: that screen says how
      // late what you owe already is, this one says when the next lot falls
      // due and whether the money will be there. Present in BOTH modes --
      // the owner deciding whether they can pay a supplier on Thursday is
      // most often the one in Simple mode.
      {
        to: '/payment-calendar',
        label: { SIMPLE: 'What you owe and when', ACCOUNTING: 'Payment Calendar' },
        icon: CalendarDays,
      },
      { to: '/office-expenses', label: 'Office Expenses', icon: Receipt },
      { to: '/money-added', label: 'Money Added', icon: Banknote },
      { to: '/budgets', label: 'Budgets', icon: PiggyBank },
      { to: '/subscriptions', label: 'Subscriptions', icon: Repeat },
      // The fixed-asset register, not the balance-sheet class. Document 7's
      // Simple-mode nav names it for the thing on the shelf.
      { to: '/assets', label: { SIMPLE: 'Equipment', ACCOUNTING: 'Assets' }, icon: Package },
    ],
  },
  {
    key: 'close',
    label: { SIMPLE: null, ACCOUNTING: 'Period Work' },
    links: [
      // Every link here is `SIMPLE: null` — V-01b, the link is NOT BUILT
      // rather than dimmed. A disabled control still tells a Simple-mode
      // owner there is a room they are not allowed into.
      //
      // The close and adjustments screens are Accounting-only because their
      // step labels and blocker sentences are generated SERVER-side in
      // accounting vocabulary, and FR-140's whole value is that the blocker
      // says exactly what to fix — paraphrasing it client-side would either
      // leak the term anyway or replace an instruction with an invention.
      { to: '/close', label: { SIMPLE: null, ACCOUNTING: 'Period Close' }, icon: Lock },
      // FR-200. `SIMPLE: null` like the rest of this group, and gated at the
      // boundary too (ACCOUNTING_ONLY_ROUTES): the column-mapping step names
      // Debit and Credit because those are the words in the user's own file,
      // and paraphrasing them would make the screen match neither the
      // spreadsheet nor the accounting.
      { to: '/imports', label: { SIMPLE: null, ACCOUNTING: 'Import records' }, icon: Upload },
      {
        to: '/adjustments',
        label: { SIMPLE: null, ACCOUNTING: 'Adjusting Entries' },
        icon: ListChecks,
      },
      // These three are blocked on ONE WORD, not on the concept:
      // `components/ui/schedule-table.tsx` hard-codes "Posted"/"Scheduled",
      // and "Posted" is Tier 1. §13.2 already supplies the Simple wording —
      // "Money you paid ahead", "Money you've been paid for work not done" —
      // so they become Simple-mode screens the moment those two status words
      // are mode-aware, with no other change.
      {
        to: '/prepaid',
        label: { SIMPLE: null, ACCOUNTING: 'Prepaid Expenses' },
        icon: CalendarClock,
      },
      {
        to: '/deferred-revenue',
        label: { SIMPLE: null, ACCOUNTING: 'Deferred Revenue' },
        icon: HandCoins,
      },
      { to: '/loans', label: { SIMPLE: null, ACCOUNTING: 'Loans' }, icon: Landmark },
    ],
  },
  {
    key: 'insights',
    label: 'Insights',
    links: [
      { to: '/reports', label: 'Reports', icon: FileText },
      // Not mode-gated, deliberately. FR-156's reader is precisely the one
      // who has never heard of accrual accounting, so putting the
      // explanation behind the mode switch hides it from the only person it
      // is for. Every sentence on the page survives the Simple-mode
      // vocabulary rule, and a server-side guard checks the explanations too.
      {
        to: '/reports/basis-comparison',
        label: { SIMPLE: 'Two ways of counting', ACCOUNTING: 'Cash vs. accrual' },
        icon: Columns2,
      },
      // FR-154, and it sits beside the basis comparison because the two
      // answer the same founder question from opposite ends — why the bank
      // balance and the profit disagree. Both modes: "where did the money
      // go" is what a founder opens the app to ask. Only the indirect
      // presentation is accountant-facing, and the page gates that alone.
      {
        to: '/reports/cash-flow',
        label: { SIMPLE: 'Where your cash went', ACCOUNTING: 'Cash Flow Statement' },
        icon: ArrowLeftRight,
      },
      // FR-116/FR-123. Both modes: the columns are an accountant's, but
      // "what is the equipment I bought still worth" is the owner's
      // question, and the answer is nowhere else in the product. The
      // register itself lives in Records as "Equipment"; this is the
      // valuation view over it.
      {
        to: '/reports/asset-schedule',
        label: { SIMPLE: 'What your equipment is worth', ACCOUNTING: 'Fixed Asset Schedule' },
        icon: Package,
      },
      // FR-160. Present in BOTH modes: §28's whole point is that a ratio
      // ships with its reading AND its limitation, which makes it a
      // Simple-mode surface rather than an accountant's one.
      {
        to: '/reports/ratios',
        label: { SIMPLE: 'How the business is doing', ACCOUNTING: 'Financial Ratios' },
        icon: Gauge,
      },
      // Refuses in place in Simple mode. Every document title, absence reason
      // and completeness sentence is generated SERVER-side in accounting
      // vocabulary, and they are the names of FILES a founder sends to a real
      // accountant — paraphrasing them would misname the files.
      {
        to: '/reports/accountant-pack',
        label: { SIMPLE: null, ACCOUNTING: 'Accountant Pack' },
        icon: Briefcase,
      },
      // FR-193, and the answer to the question the product exists to make
      // answerable. It is present in BOTH modes on purpose: the owner who
      // needs to know whether to trust their numbers is most often the one
      // in Simple mode, and the Trial Balance's own limitations copy already
      // sends the reader here by name.
      {
        to: '/verification',
        label: { SIMPLE: 'Are my books OK?', ACCOUNTING: 'Verification Report' },
        icon: ShieldCheck,
      },
      { to: '/timeline', label: 'Timeline', icon: Clock },
      { to: '/tags', label: 'Tags', icon: Tag },
      // PRD 71. Present in both modes: "proof" is not Tier 1 vocabulary and
      // the question this answers -- where is that receipt -- is asked far
      // more often by the owner than by the bookkeeper.
      {
        to: '/documents',
        label: { SIMPLE: 'Proof you saved', ACCOUNTING: 'Documents' },
        icon: Paperclip,
      },
      // FR-181 says the glossary is reachable by "search or navigation".
      // Without this entry it was reachable only from a tooltip or a
      // first-run panel — which serves a reader who already has the term in
      // front of them, and not the one who arrives with a question and no
      // idea what the word is. Present in both modes: V-02 keeps the
      // accounting vocabulary available in Simple mode deliberately, because
      // hiding it entirely would stop the user ever learning it.
      {
        to: '/glossary',
        label: { SIMPLE: 'What words mean', ACCOUNTING: 'Glossary' },
        icon: BookOpen,
      },
      // The raw event log — its filter is typed in backend event names
      // (`journal.posted`), which is Tier 1 vocabulary in the one place a
      // user must type. Timeline is the same event stream rendered in plain
      // language, and it stays in the Simple nav, so no record is out of
      // reach (M-03) — only the raw view of it is unmarked.
      {
        to: '/audit-trail',
        label: { SIMPLE: null, ACCOUNTING: 'Audit Trail' },
        icon: ShieldCheck,
      },
    ],
  },
];

/**
 * ── Record — the one destination the nav model was missing ─────────────
 *
 * §6.3 puts a **Record** button in the App Header and §15 puts **Record**
 * in the mobile bottom tab bar, so two separate pieces of chrome need the
 * same answer to "where does recording start?". Before this constant there
 * was no answer anywhere in the model: `NAV_MODEL` describes places to
 * *look at* records and never named the action that creates one.
 *
 * It is deliberately **not** a `NAV_MODEL` entry, i.e. not a sidebar link.
 * Record is a primary action, not a section, and the header button already
 * carries it on desktop — a third copy in the sidebar would put the same
 * affordance on screen twice at every breakpoint above `md`.
 *
 * The target is `/journal/new`, which today is the action picker for both
 * modes: pick what happened, fill one guided form, read a plain-language
 * confirmation (PRD §21 rows 2–4). M-05 requires one route per screen
 * across modes, so there is no Simple-only alias — the *label* changes,
 * the URL does not. A URL is not interface copy (see `tier1-terms.ts` on
 * why `href` is not scanned for Tier 1 terms); the visible label is, and
 * in Simple mode it says "Record".
 */
export const RECORD_ROUTE = '/journal/new';

const RECORD_DEF: NavItemDef = {
  to: RECORD_ROUTE,
  icon: PlusCircle,
  // §13.2 has no row for this action. Simple mode names the thing the user
  // is doing; Accounting mode names the artefact it produces, which is the
  // wording an accountant expects on the same button.
  label: { SIMPLE: 'Record', ACCOUNTING: 'New entry' },
};

/** The single source of truth for the Record affordance, in one mode. */
export function buildRecordItem(mode: Mode): NavItem {
  return {
    to: RECORD_DEF.to,
    // Neither branch is null, so this cannot be absent in either mode —
    // unlike a `NAV_MODEL` link, Record has no "hidden in this mode" state.
    label: resolve(RECORD_DEF.label, mode)!,
    icon: RECORD_DEF.icon,
  };
}

/**
 * The sidebar for one mode. Links whose label resolves to `null` are not
 * built, and a group left with no links is not built either — so Simple mode
 * gets a shorter nav, not a nav full of gaps.
 */
export function buildNavGroups(mode: Mode): NavGroup[] {
  const groups: NavGroup[] = [];
  for (const group of NAV_MODEL) {
    const links: NavItem[] = [];
    for (const link of group.links) {
      const label = resolve(link.label, mode);
      if (label === null) continue;
      links.push({ to: link.to, label, icon: link.icon, ...(link.end ? { end: true } : {}) });
    }
    if (links.length === 0) continue;
    groups.push({ key: group.key, label: resolve(group.label, mode) ?? '', links });
  }
  return groups;
}

/**
 * ── The mobile bottom tab bar (§15) ────────────────────────────────────
 *
 * > Mobile (< 640): "Bottom tab bar: Dashboard · Record · Reports · More.
 * > Sidebar becomes a sheet."
 *
 * Two separate statements, and the product had only ever implemented the
 * second half: the hamburger drawer *was* the primary navigation on a
 * phone, which put every destination two taps and a scroll away and left
 * the app's most common action — recording something, standing in a shop —
 * behind a menu.
 *
 * Only the three link tabs are modelled here. **More** is not a
 * destination: it opens the same sidebar sheet, so it is a button owned by
 * the shell, and modelling it as a route would make it look like a screen
 * that does not exist.
 *
 * Dashboard and Reports are looked up in `NAV_MODEL` rather than re-spelt,
 * so a label edited for the sidebar cannot drift from the label on the tab
 * bar sitting under it.
 */
export function buildBottomTabs(mode: Mode): NavItem[] {
  const byRoute = new Map(
    buildNavGroups(mode)
      .flatMap((group) => group.links)
      .map((link) => [link.to, link]),
  );
  const dashboard = byRoute.get('/');
  const reports = byRoute.get('/reports');
  // Both are present in both modes today. If either is ever hidden in a
  // mode, its tab is dropped rather than rendered as a dead label — the
  // same "absent, not dimmed" rule V-01b applies to the sidebar.
  return [...(dashboard ? [dashboard] : []), buildRecordItem(mode), ...(reports ? [reports] : [])];
}
