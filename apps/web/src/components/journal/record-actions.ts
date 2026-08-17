import {
  ArrowLeftRight,
  Banknote,
  FileText,
  HandCoins,
  Landmark,
  PencilLine,
  PiggyBank,
  Receipt,
  ReceiptText,
  TrendingUp,
  Undo2,
  Wallet,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { PostableEntryType } from '@/lib/journal-entry-type.js';
import type { ActionPickerGroup } from './action-picker.js';
import type { RegisterActionType } from './register-actions.js';

/**
 * The Record flow's catalogue of business actions — PRD screen 2.
 *
 * ── Why this is grouped by what the reader is DOING ──────────────────────
 *
 * `lib/journal-entry-type.ts` already names the eight postable types, but it
 * names them the way the ledger does: Expense, Income, Transfer, Capital
 * Return. That list is correct and it is unusable as a first screen, because
 * an owner standing in a shop is not looking for "Capital Return" — they are
 * looking for "money going out". So the ledger's list stays where it is, as
 * the source of truth for which types exist, and this file decides only how
 * they are presented: four groups that answer "what just happened?", each
 * option written twice.
 *
 * ── Two whole labels, never one label with a word swapped (§13.3) ────────
 *
 * Every option carries a complete Simple sentence and a complete Accounting
 * label. They are not translations of each other and one is not derived from
 * the other — "You paid for something" and "Expense" are two ways of naming
 * the same action to two different readers. Running a term substitution over
 * a sentence is exactly what §13.3 warns against, and it is how this codebase
 * previously produced "View full what we recorded".
 *
 * `keywords` exist because search has to match the word the reader reaches
 * for, which is very often not the word on screen: someone typing "receipt",
 * "bought" or "bill" means an expense.
 *
 * ── Two kinds of action, one catalogue (FR-30) ───────────────────────────
 *
 * Some actions post through `/journal/*` directly (`PostableEntryType`);
 * others run through a register that owns its own engine — an invoice, a
 * bill, an asset, a loan (`RegisterActionType`, see `register-actions.tsx`). The
 * distinction is real and it is none of the reader's business: "you paid for
 * something" and "you paid a bill" are the same kind of sentence to the person
 * recording them, so they sit in the same group and look identical.
 *
 * ── One group is Accounting mode only ────────────────────────────────────
 *
 * "Something else" — the manual multi-line entry (FR-40) — is the single
 * exception to "every action is written twice". Its form is a grid of debits
 * and credits, and both words are Tier 1 (§13.3). There is no honest Simple
 * paraphrase: "in/out" and "up/down" are each wrong for half the chart of
 * accounts, because a debit raises an expense and lowers a liability. So the
 * group is ABSENT from the picker in Simple mode rather than reworded into
 * something untrue — which is what V-01b asks for. `accountingOnly` on the
 * group is how that is expressed; `recordActionGroups` drops it.
 *
 * ── FR-37: never offer an action the engine cannot post ──────────────────
 *
 * Two of FR-30's fourteen are deliberately absent rather than stubbed, and
 * a third is offered only in the half that has an engine:
 *
 * - **bought stock / sold stock** — there is no inventory engine (no `Product`
 *   and no `Inventory` model; Phase 2). A card that opened a form which could
 *   not post would be worse than the card not being there.
 * - **lent/borrowed** — *borrowed* is offered, because `POST /loans` records
 *   the drawdown and its whole schedule (FR-134). *Lent* is not: the business
 *   lending money out has no engine at all. The card is therefore written as
 *   "borrowed" rather than as the requirement's slash, and "lent" survives in
 *   `keywords` so the search still lands somewhere honest.
 */

export interface RecordActionCopy {
  label: string;
  description: string;
}

/**
 * Everything the picker can offer, whichever engine ends up posting it.
 *
 * `'manual-entry'` is spelled here rather than added to `POSTABLE_ENTRY_TYPES`
 * in `lib/journal-entry-type.ts`: that list is the set of FIXED-SHAPE actions
 * with a one-to-one form, and the manual entry is defined by having no fixed
 * shape at all. Everything keyed on that list — the labels, the descriptions,
 * `FORM_BY_KIND` — would have to carry an entry whose form takes different
 * props and whose "type" the server chooses.
 */
export const MANUAL_ENTRY_ACTION = 'manual-entry';

export type RecordActionValue = PostableEntryType | RegisterActionType | typeof MANUAL_ENTRY_ACTION;

export interface RecordAction {
  value: RecordActionValue;
  simple: RecordActionCopy;
  accounting: RecordActionCopy;
  keywords: readonly string[];
  icon: LucideIcon;
}

interface RecordActionGroupDefinition {
  id: string;
  simpleLabel: string;
  accountingLabel: string;
  /** Dropped entirely in Simple mode — see this file's header. Only one
   * group sets it, and it should stay that way: an action a reader cannot
   * be offered is normally a missing engine (FR-37), not a vocabulary
   * problem. */
  accountingOnly?: boolean;
  actions: readonly RecordAction[];
}

export const RECORD_ACTION_GROUPS = [
  {
    id: 'money-in',
    simpleLabel: 'Money coming in',
    accountingLabel: 'Money in',
    actions: [
      {
        value: 'income',
        simple: {
          label: 'You were paid for something you sold',
          description:
            'Money arriving from a sale you have not recorded yet. Say where it landed and what it was for.',
        },
        accounting: {
          label: 'Income',
          description: 'Money arriving in a Money Location as revenue.',
        },
        keywords: ['sale', 'sold', 'revenue', 'earned', 'takings', 'cash in'],
        icon: TrendingUp,
      },
      {
        value: 'invoice-receipt',
        simple: {
          label: 'A customer paid an invoice you sent',
          description:
            'Pick the invoice they settled. This is the money arriving, not a second sale — you counted the sale when you invoiced.',
        },
        accounting: {
          label: 'Receipt against an invoice',
          description: 'Settle an outstanding invoice, in full or in part.',
        },
        keywords: ['customer', 'client', 'invoice', 'receipt', 'settled', 'collected', 'paid me'],
        icon: ReceiptText,
      },
      {
        value: 'client-payment',
        simple: {
          label: 'A customer paid you with no invoice raised',
          description:
            'Money from a named customer that was never invoiced — a walk-in, a deposit, a one-off job.',
        },
        accounting: {
          label: 'Client Payment',
          description: 'A one-off payment received from a named client.',
        },
        keywords: ['customer', 'client', 'one-off', 'walk in', 'cash', 'deposit'],
        icon: HandCoins,
      },
    ],
  },
  {
    id: 'money-out',
    simpleLabel: 'Money going out',
    accountingLabel: 'Money out',
    actions: [
      {
        value: 'expense',
        simple: {
          label: 'You paid for something the business needed',
          description:
            'Money leaving one of your money locations for a business cost. Rent, stock, a repair, a subscription.',
        },
        accounting: {
          label: 'Expense',
          description: 'Money leaving a Money Location for a business cost.',
        },
        keywords: ['bought', 'buy', 'cost', 'spend', 'spent', 'bill', 'receipt', 'purchase'],
        icon: Receipt,
      },
      {
        value: 'bill-payment',
        simple: {
          label: 'You paid a bill you had recorded',
          description:
            'Pick the bill you settled. The cost was already counted when the bill arrived, so this only moves the money.',
        },
        accounting: {
          label: 'Payment against a bill',
          description: 'Settle an outstanding bill, in full or in part.',
        },
        keywords: ['supplier', 'vendor', 'bill', 'settle', 'pay off', 'outstanding'],
        icon: Banknote,
      },
      {
        value: 'vendor-payment',
        simple: {
          label: 'You paid a supplier with no bill recorded',
          description: 'A one-off payment to a supplier where no bill was ever put on the books.',
        },
        accounting: {
          label: 'Vendor Payment',
          description: 'A one-off payment to a named vendor.',
        },
        keywords: ['supplier', 'vendor', 'one-off', 'cash', 'pay'],
        icon: Wallet,
      },
    ],
  },
  {
    id: 'unpaid',
    // NOT "on credit". "Credit" is a Tier 1 term (§13.3) and V-01 has no
    // exception for the everyday English sense of it — `action-picker.test.tsx`
    // caught this exact heading. It stays in `keywords` below, which never
    // reaches the DOM, so someone who types "credit" still finds these two.
    simpleLabel: 'Sold or bought, not paid yet',
    accountingLabel: 'Receivables and payables',
    actions: [
      {
        value: 'invoice',
        simple: {
          label: 'You sold something and have not been paid yet',
          description:
            'Raise the invoice. The sale counts from today because today is when you did the work, and the amount sits under money owed to you until it arrives.',
        },
        accounting: {
          label: 'New invoice',
          description: 'Raise an invoice against a client and deal.',
        },
        keywords: ['sold', 'sale', 'invoice', 'bill them', 'credit', 'owed to me', 'customer'],
        icon: FileText,
      },
      {
        value: 'bill',
        simple: {
          label: 'A supplier sent you a bill you have not paid',
          description:
            'Record the bill. The cost counts now while the money is still with you, and the amount sits under money you owe until you pay it.',
        },
        accounting: {
          label: 'New bill',
          description: "Record a vendor's bill against the vendor.",
        },
        keywords: ['bill', 'invoice from', 'supplier', 'vendor', 'owe', 'credit', 'received'],
        icon: Receipt,
      },
    ],
  },
  {
    id: 'borrowing',
    simpleLabel: 'Money you borrowed',
    accountingLabel: 'Loans',
    actions: [
      {
        value: 'loan-drawdown',
        simple: {
          label: 'You borrowed money and have to pay it back',
          description:
            'A loan from a bank or a person. The money arrives now, and what you owe is set out month by month so you can see the plan.',
        },
        accounting: {
          label: 'Loan drawdown',
          description: 'Record a loan and generate its full repayment schedule.',
        },
        // "lent" is here and nowhere on the card: the business lending money
        // out has no engine (see `LoanDrawdownAction`), so someone typing it
        // is offered the nearest true thing rather than an empty result.
        keywords: [
          'loan',
          'borrow',
          'borrowed',
          'lend',
          'lent',
          'bank',
          'finance',
          'debt',
          'drawdown',
          'owe',
          'mortgage',
          'instalment',
        ],
        icon: Landmark,
      },
    ],
  },
  {
    id: 'things',
    simpleLabel: 'Things the business owns',
    accountingLabel: 'Fixed assets',
    actions: [
      {
        value: 'equipment',
        simple: {
          label: 'You bought equipment that will last years',
          description:
            'A machine, a vehicle, a computer. It is not charged to this one month — what you paid stays under what you own.',
        },
        accounting: {
          label: 'Acquire an asset',
          description: 'Record a fixed-asset acquisition in the Asset Register.',
        },
        keywords: ['equipment', 'machine', 'vehicle', 'computer', 'asset', 'bought', 'capital'],
        icon: Wrench,
      },
    ],
  },
  {
    id: 'owners',
    simpleLabel: 'You and the business',
    accountingLabel: "Owners' capital",
    actions: [
      {
        value: 'capital-investment',
        simple: {
          label: 'You put your own money into the business',
          description: 'Personal money going in. It is not a sale, so it does not count as profit.',
        },
        accounting: {
          label: 'Capital Investment',
          description: 'A founder puts personal money into the company.',
        },
        keywords: ['owner', 'founder', 'invest', 'capital', 'put in', 'inject'],
        icon: PiggyBank,
      },
      {
        value: 'capital-return',
        simple: {
          label: 'You took back money you had put in',
          description:
            'Giving a founder back what they invested. Capped by policy, so the system may refuse part of it.',
        },
        accounting: {
          label: 'Capital Return',
          description: "Return a founder's invested capital (capped by policy).",
        },
        keywords: ['owner', 'founder', 'refund', 'capital', 'take back', 'withdraw'],
        icon: Undo2,
      },
      {
        value: 'profit-withdrawal',
        simple: {
          label: 'You took out your share of the profit',
          description:
            'Paying a founder their share of what the business made. It is not a wage and it is not a cost.',
        },
        accounting: {
          label: 'Profit Withdrawal',
          description: "Pay out a founder's share of profit.",
        },
        keywords: ['owner', 'founder', 'drawings', 'dividend', 'share', 'profit', 'take out'],
        icon: Wallet,
      },
    ],
  },
  {
    id: 'moving',
    simpleLabel: 'Moving your own money',
    accountingLabel: 'Transfers',
    actions: [
      {
        value: 'transfer',
        simple: {
          label: 'You moved money between your own accounts',
          description:
            'Cash to the bank, one bank to another. Nothing is earned and nothing is spent — the total is unchanged.',
        },
        accounting: {
          label: 'Transfer',
          description: 'Move money between two of your own Money Locations.',
        },
        keywords: ['move', 'deposit', 'withdraw', 'bank', 'cash', 'between'],
        icon: ArrowLeftRight,
      },
    ],
  },
  {
    id: 'manual',
    accountingOnly: true,
    // Never rendered — the group is dropped before any label is read in
    // Simple mode. Present because the shape requires it, and written
    // honestly rather than left as a placeholder in case that ever changes.
    simpleLabel: 'Something else',
    accountingLabel: 'Anything else',
    actions: [
      {
        value: MANUAL_ENTRY_ACTION,
        simple: {
          label: 'Something none of the others describe',
          description: 'Write out the parts of the record yourself.',
        },
        accounting: {
          label: 'Manual Entry',
          description:
            'Write the lines yourself — any accounts, any number of them. For a compound or unusual entry the other actions cannot express.',
        },
        keywords: [
          'manual',
          'journal',
          'compound',
          'adjustment',
          'reclassify',
          'correction',
          'general',
          'multi line',
          'debit',
          'credit',
          'something else',
          'other',
        ],
        icon: PencilLine,
      },
    ],
  },
] as const satisfies readonly RecordActionGroupDefinition[];

type CataloguedAction = (typeof RECORD_ACTION_GROUPS)[number]['actions'][number]['value'];

/**
 * Every postable type is offered on the picker, checked at compile time.
 *
 * A type added to `POSTABLE_ENTRY_TYPES` with no copy written for it would
 * otherwise silently vanish from the only screen that can record it — the
 * failure mode being an action the backend supports and the product hides.
 * This turns that into a type error at the point the type was added.
 */
type MissingRecordCopy = Exclude<RecordActionValue, CataloguedAction>;
const everyOfferableActionIsOffered: MissingRecordCopy extends never
  ? true
  : ['No Record-flow copy written for', MissingRecordCopy] = true;
void everyOfferableActionIsOffered;

/** Flat lookup for the heading a chosen action should render under. */
export function recordActionCopy(
  value: RecordActionValue,
  isSimple: boolean,
): RecordActionCopy | undefined {
  for (const group of RECORD_ACTION_GROUPS) {
    for (const action of group.actions) {
      if (action.value === value) return isSimple ? action.simple : action.accounting;
    }
  }
  return undefined;
}

/** The picker's `groups` prop, resolved for one reader's vocabulary.
 *
 * An `accountingOnly` group is filtered out rather than rendered with its
 * Simple copy — V-01b: the words that make it un-offerable would still be
 * selected, copied, printed and read aloud from a hidden element. */
export function recordActionGroups(isSimple: boolean): ActionPickerGroup<RecordActionValue>[] {
  // `'accountingOnly' in group` rather than `group.accountingOnly`: the
  // catalogue is `as const`, so only the one group that sets the flag has
  // the property at all.
  const offered = RECORD_ACTION_GROUPS.filter(
    (group) => !(isSimple && 'accountingOnly' in group && group.accountingOnly),
  );
  return offered.map((group) => ({
    id: group.id,
    label: isSimple ? group.simpleLabel : group.accountingLabel,
    options: group.actions.map((action) => {
      const copy = isSimple ? action.simple : action.accounting;
      return {
        value: action.value,
        label: copy.label,
        description: copy.description,
        keywords: action.keywords,
        icon: action.icon,
      };
    }),
  }));
}
