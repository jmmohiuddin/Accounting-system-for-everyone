import { describe, expect, it } from 'vitest';
import {
  Prisma,
  type Account,
  type JournalEntry,
  type JournalLine,
  type MoneyAccount,
} from '@prisma/client';
import type {
  EntryContext,
  EntryOrigin,
  JournalLineWithNames,
} from '../../../src/repositories/entry-context-repository/types.js';
import {
  AMOUNT_TOKEN,
  readCategoryName,
  readMoneyLocationName,
  readMovement,
  readParty,
  writeBalanceSentence,
  writeHeadline,
  writeLineExplanation,
  writeNotes,
} from '../../../src/services/entry-explanation/phrasing.js';
import { makeAccount } from '../../helpers/account-fixture.js';

/**
 * Every sentence the confirmation layer can produce, checked without a
 * database — the vocabulary is pure, so its whole surface is reachable
 * here. The live-database suite next door proves the OTHER half: that
 * these words get attached to the entry that was really posted.
 */

function d(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

// Names are deliberately ordinary, founder-chosen ones. A fixture named
// "Accounts Receivable" would let jargon into the assertions through the
// back door and make the GAC-06 sweep at the bottom of this file
// meaningless.
const BANK_GL = makeAccount({
  id: 'acct-bank',
  code: '1100',
  name: 'Money in the bank',
  type: 'ASSET',
  systemRole: 'BANK',
});
const OFFICE_EXPENSES = makeAccount({
  id: 'acct-office',
  code: '6900',
  name: 'Office Expenses',
  type: 'EXPENSE',
  systemRole: 'OFFICE_EXPENSE',
});
const PROJECT_REVENUE = makeAccount({
  id: 'acct-revenue',
  code: '4100',
  name: 'Project Revenue',
  type: 'REVENUE',
  systemRole: 'SALES_REVENUE',
});
const OWED_BY_CUSTOMERS = makeAccount({
  id: 'acct-ar',
  code: '1500',
  name: 'Money customers owe us',
  type: 'ASSET',
  systemRole: 'ACCOUNTS_RECEIVABLE',
});
const OWED_TO_SUPPLIERS = makeAccount({
  id: 'acct-ap',
  code: '2300',
  name: 'Money we owe suppliers',
  type: 'LIABILITY',
  systemRole: 'ACCOUNTS_PAYABLE',
});
const OWNER_CAPITAL = makeAccount({
  id: 'acct-capital',
  code: '3100',
  name: "Mohiuddin's investment",
  type: 'EQUITY',
  equitySubtype: 'CAPITAL',
});

const BANK: MoneyAccount = {
  id: 'money-bank',
  type: 'BANK',
  name: 'City Bank current',
  archivedAt: null,
  createdAt: new Date(),
};
const PETTY_CASH: MoneyAccount = {
  id: 'money-cash',
  type: 'CASH',
  name: 'Petty cash box',
  archivedAt: null,
  createdAt: new Date(),
};

function line(
  overrides: Partial<JournalLine> & Pick<JournalLine, 'id' | 'accountId'>,
): JournalLine {
  return {
    journalEntryId: 'entry-1',
    debit: d('0.00'),
    credit: d('0.00'),
    moneyAccountId: null,
    founderId: null,
    createdAt: new Date(),
    ...overrides,
  };
}

function named(
  account: Account,
  amounts: { debit?: string; credit?: string },
  moneyAccount: MoneyAccount | null = null,
): JournalLineWithNames {
  return {
    line: line({
      id: `line-${account.id}`,
      accountId: account.id,
      debit: d(amounts.debit ?? '0.00'),
      credit: d(amounts.credit ?? '0.00'),
      moneyAccountId: moneyAccount?.id ?? null,
    }),
    account,
    moneyAccount,
  };
}

function entry(overrides: Partial<JournalEntry> = {}): JournalEntry {
  return {
    id: 'entry-1',
    entryType: 'EXPENSE',
    referenceNumber: 'JE-2026-000001',
    entryDate: new Date('2026-03-04'),
    serverCreatedAt: new Date('2026-03-04T10:00:00Z'),
    createdByFounderId: 'founder-1',
    reason: null,
    isAdjusting: false,
    sourceType: null,
    sourceId: null,
    isClosing: false,
    reversalOfEntryId: null,
    sourceEntryId: null,
    ...overrides,
  };
}

function context(
  lines: JournalLineWithNames[],
  overrides: { entry?: Partial<JournalEntry>; origin?: EntryOrigin | null } = {},
): EntryContext {
  return {
    entry: entry(overrides.entry),
    lines,
    origin: overrides.origin ?? null,
  };
}

/** The three worked examples the rest of this suite reads against. */
const expensePaid = context([
  named(BANK_GL, { credit: '4500.00' }, BANK),
  named(OFFICE_EXPENSES, { debit: '4500.00' }),
]);

const transferBetweenOwnAccounts = context(
  [named(BANK_GL, { credit: '10000.00' }, BANK), named(BANK_GL, { debit: '10000.00' }, PETTY_CASH)],
  { entry: { entryType: 'TRANSFER' } },
);

const receiptAgainstInvoice = context(
  [named(BANK_GL, { debit: '25000.00' }, BANK), named(OWED_BY_CUSTOMERS, { credit: '25000.00' })],
  {
    entry: { entryType: 'REVENUE' },
    origin: {
      kind: 'RECEIPT',
      clientId: 'client-1',
      clientName: 'Acme Ltd',
      invoiceNumber: 'INV-2026-000012',
    },
  },
);

describe('readMovement', () => {
  it('reads an expense as money leaving one place', () => {
    const movement = readMovement(expensePaid.lines);
    expect(movement.shape).toBe('MONEY_OUT');
    expect(movement.amount.toFixed(2)).toBe('4500.00');
    expect(movement.outOf.map((m) => m.name)).toEqual(['City Bank current']);
  });

  it('reads a transfer as money in AND out, not as a net of zero', () => {
    const movement = readMovement(transferBetweenOwnAccounts.lines);
    expect(movement.shape).toBe('TRANSFER');
    expect(movement.amount.toFixed(2)).toBe('10000.00');
    expect(movement.outOf.map((m) => m.name)).toEqual(['City Bank current']);
    expect(movement.into.map((m) => m.name)).toEqual(['Petty cash box']);
  });

  it('reads an entry with no money lines by its total, not as zero', () => {
    const invoiceIssued = context([
      named(OWED_BY_CUSTOMERS, { debit: '25000.00' }),
      named(PROJECT_REVENUE, { credit: '25000.00' }),
    ]);
    const movement = readMovement(invoiceIssued.lines);
    expect(movement.shape).toBe('NO_MONEY');
    expect(movement.amount.toFixed(2)).toBe('25000.00');
  });
});

describe('writeHeadline', () => {
  it('states what an expense did, naming the money location', () => {
    const headline = writeHeadline(expensePaid, readMovement(expensePaid.lines));
    expect(headline.text).toBe(`You paid ${AMOUNT_TOKEN} from City Bank current.`);
    expect(headline.amount?.toFixed(2)).toBe('4500.00');
  });

  it('names the founder-chosen category when the Office Expense register posted it', () => {
    const fromRegister = context(expensePaid.lines, {
      origin: { kind: 'OFFICE_EXPENSE', category: 'Internet bill', description: null },
    });
    const headline = writeHeadline(fromRegister, readMovement(fromRegister.lines));
    expect(headline.text).toBe(
      `You paid ${AMOUNT_TOKEN} from City Bank current for Internet bill.`,
    );
  });

  it('states a transfer as a move between two named places', () => {
    const movement = readMovement(transferBetweenOwnAccounts.lines);
    const headline = writeHeadline(transferBetweenOwnAccounts, movement);
    expect(headline.text).toBe(
      `You moved ${AMOUNT_TOKEN} from City Bank current to Petty cash box.`,
    );
    expect(headline.amount?.toFixed(2)).toBe('10000.00');
  });

  it('names the client who paid, on a receipt', () => {
    const movement = readMovement(receiptAgainstInvoice.lines);
    const headline = writeHeadline(receiptAgainstInvoice, movement);
    expect(headline.text).toBe(
      `Acme Ltd paid you ${AMOUNT_TOKEN}, and it went into City Bank current.`,
    );
    expect(headline.amount?.toFixed(2)).toBe('25000.00');
  });

  it('announces a correction as a correction, whichever way money moved', () => {
    const reversal = context(expensePaid.lines, { entry: { entryType: 'REVERSAL' } });
    const headline = writeHeadline(reversal, readMovement(reversal.lines));
    expect(headline.text).toBe(`You undid an earlier entry worth ${AMOUNT_TOKEN}.`);
  });

  it('names the vendor a bill payment went to', () => {
    const vendorPayment = context(
      [named(BANK_GL, { credit: '8000.00' }, BANK), named(OWED_TO_SUPPLIERS, { debit: '8000.00' })],
      {
        origin: {
          kind: 'PAYMENT',
          vendorId: 'vendor-1',
          vendorName: 'Rahim Traders',
          billNumber: 'BILL-2026-000004',
        },
      },
    );
    const headline = writeHeadline(vendorPayment, readMovement(vendorPayment.lines));
    expect(headline.text).toBe(`You paid Rahim Traders ${AMOUNT_TOKEN} from City Bank current.`);
  });

  it('says who put money into the business, when a Money Deposit names them', () => {
    const capital = context(
      [named(BANK_GL, { debit: '50000.00' }, BANK), named(OWNER_CAPITAL, { credit: '50000.00' })],
      {
        entry: { entryType: 'CAPITAL_CONTRIBUTION' },
        origin: {
          kind: 'MONEY_DEPOSIT',
          reason: 'OWNER_CAPITAL',
          founderId: 'founder-1',
          founderName: 'Mohiuddin',
        },
      },
    );
    const headline = writeHeadline(capital, readMovement(capital.lines));
    expect(headline.text).toBe(
      `Mohiuddin put ${AMOUNT_TOKEN} into the business, and it went into City Bank current.`,
    );
  });
});

describe('writeNotes', () => {
  it('tells a founder a receipt is not new income (FR-73)', () => {
    const notes = writeNotes(receiptAgainstInvoice, readMovement(receiptAgainstInvoice.lines));
    expect(notes).toContain(
      "This isn't new income — you already counted this sale when you invoiced. This is the money arriving.",
    );
  });

  it('tells a founder a transfer is neither income nor expense (FR-21)', () => {
    const notes = writeNotes(
      transferBetweenOwnAccounts,
      readMovement(transferBetweenOwnAccounts.lines),
    );
    expect(notes.join(' ')).toContain('not income and it is not an expense');
    expect(notes.join(' ')).toContain('total you hold has not changed');
  });

  it('says nothing extra about an ordinary expense', () => {
    expect(writeNotes(expensePaid, readMovement(expensePaid.lines))).toEqual([]);
  });

  it('promises a correction erased nothing', () => {
    const reversal = context(expensePaid.lines, { entry: { entryType: 'REVERSAL' } });
    expect(writeNotes(reversal, readMovement(reversal.lines)).join(' ')).toContain(
      'Nothing was erased',
    );
  });
});

describe('writeLineExplanation', () => {
  it('describes a money line as the founder experiences it', () => {
    const explained = writeLineExplanation(named(BANK_GL, { credit: '4500.00' }, BANK));
    expect(explained.direction).toBe('DOWN');
    expect(explained.sentence.text).toBe(`Your City Bank current went down by ${AMOUNT_TOKEN}.`);
    expect(explained.amount.toFixed(2)).toBe('4500.00');
  });

  it('describes a spending category by name and says what it means', () => {
    const explained = writeLineExplanation(named(OFFICE_EXPENSES, { debit: '4500.00' }));
    expect(explained.direction).toBe('UP');
    expect(explained.sentence.text).toBe(
      `Office Expenses went up by ${AMOUNT_TOKEN} — this is what the money was spent on.`,
    );
  });

  it('reads a settled receivable as a customer paying, not as a column moving', () => {
    const explained = writeLineExplanation(named(OWED_BY_CUSTOMERS, { credit: '25000.00' }));
    expect(explained.direction).toBe('DOWN');
    expect(explained.sentence.text).toContain(
      'a customer has now settled that much of what they owed',
    );
  });

  it('reads a growing payable as owing suppliers more', () => {
    const explained = writeLineExplanation(named(OWED_TO_SUPPLIERS, { credit: '8000.00' }));
    expect(explained.direction).toBe('UP');
    expect(explained.sentence.text).toContain('more money you owe your suppliers');
  });

  it('reads revenue as money earned', () => {
    const explained = writeLineExplanation(named(PROJECT_REVENUE, { credit: '25000.00' }));
    expect(explained.direction).toBe('UP');
    expect(explained.sentence.text).toContain('money the business earned');
  });

  it("reads owner equity as the owners' stake", () => {
    const explained = writeLineExplanation(named(OWNER_CAPITAL, { credit: '50000.00' }));
    expect(explained.direction).toBe('UP');
    expect(explained.sentence.text).toContain("owners' stake in the business grew");
  });
});

describe('writeBalanceSentence', () => {
  it('names a money location the way a founder would check it', () => {
    const said = writeBalanceSentence('MONEY_LOCATION', 'City Bank current', null, d('81300.00'));
    expect(said.text).toBe(`Your City Bank current balance is now ${AMOUNT_TOKEN}.`);
    expect(said.amount?.toFixed(2)).toBe('81300.00');
  });

  it('says a spending category as a running total spent', () => {
    const said = writeBalanceSentence(
      'LEDGER_POSITION',
      'Office Expenses',
      OFFICE_EXPENSES,
      d('19200.00'),
    );
    expect(said.text).toBe(`You have spent ${AMOUNT_TOKEN} on Office Expenses so far.`);
  });

  it('says what customers still owe, in those words', () => {
    const said = writeBalanceSentence(
      'LEDGER_POSITION',
      'Money customers owe us',
      OWED_BY_CUSTOMERS,
      d('42000.00'),
    );
    expect(said.text).toContain('everything your customers still owe you');
  });

  it('says what is still owed to suppliers as owing', () => {
    const said = writeBalanceSentence(
      'LEDGER_POSITION',
      'Money we owe suppliers',
      OWED_TO_SUPPLIERS,
      d('7000.00'),
    );
    expect(said.text).toContain('everything you still owe your suppliers');
  });
});

describe('the supporting facts a confirmation names', () => {
  it('names the money location for a single-location action and neither for a transfer', () => {
    expect(readMoneyLocationName(readMovement(expensePaid.lines))).toBe('City Bank current');
    expect(readMoneyLocationName(readMovement(transferBetweenOwnAccounts.lines))).toBeNull();
  });

  it('names the category from the spending account, or from the register that owns one', () => {
    expect(readCategoryName(expensePaid, readMovement(expensePaid.lines))).toBe('Office Expenses');
    const fromRegister = context(expensePaid.lines, {
      origin: { kind: 'OFFICE_EXPENSE', category: 'Internet bill', description: null },
    });
    expect(readCategoryName(fromRegister, readMovement(fromRegister.lines))).toBe('Internet bill');
  });

  it('claims no category for a transfer, because there honestly is none', () => {
    expect(
      readCategoryName(transferBetweenOwnAccounts, readMovement(transferBetweenOwnAccounts.lines)),
    ).toBeNull();
  });

  it('names the party only when a register knows one', () => {
    expect(readParty(receiptAgainstInvoice.origin)).toEqual({
      kind: 'CLIENT',
      id: 'client-1',
      name: 'Acme Ltd',
    });
    expect(readParty(null)).toBeNull();
  });
});

/**
 * GAC-06, enforced rather than hoped for: Simple Mode exposes no debit,
 * credit, account code or journal terminology ANYWHERE. This sweep runs
 * over every string the vocabulary can emit for a representative set of
 * postings — including the account names, which is why the fixtures at
 * the top of this file are named the way a founder would name them.
 */
describe('GAC-06: no accounting vocabulary escapes', () => {
  const FORBIDDEN_WORDS = [
    'debit',
    'credit',
    'journal',
    'ledger',
    'general ledger',
    'double-entry',
    'chart of accounts',
    'accounts receivable',
    'accounts payable',
    'trial balance',
    'posting',
    'gl ',
    'dr ',
    'cr ',
  ];

  function everyString(context: EntryContext): string[] {
    const movement = readMovement(context.lines);
    const lines = context.lines.map(writeLineExplanation);
    return [
      writeHeadline(context, movement).text,
      ...writeNotes(context, movement),
      ...lines.map((l) => l.sentence.text),
      ...lines.map((l) => l.accountName),
      readCategoryName(context, movement) ?? '',
      readMoneyLocationName(movement) ?? '',
      ...context.lines.map(({ account, moneyAccount }) =>
        [
          writeBalanceSentence('LEDGER_POSITION', account.name, account, d('1234.00')).text,
          moneyAccount
            ? writeBalanceSentence('MONEY_LOCATION', moneyAccount.name, null, d('1234.00')).text
            : '',
        ].join(' '),
      ),
    ];
  }

  const cases: [string, EntryContext][] = [
    ['an expense paid', expensePaid],
    ['a transfer between own accounts', transferBetweenOwnAccounts],
    ['a receipt against an invoice', receiptAgainstInvoice],
    [
      'an invoice raised',
      context([
        named(OWED_BY_CUSTOMERS, { debit: '25000.00' }),
        named(PROJECT_REVENUE, { credit: '25000.00' }),
      ]),
    ],
    ['a correction', context(expensePaid.lines, { entry: { entryType: 'REVERSAL' } })],
    [
      'an owner investing',
      context([
        named(BANK_GL, { debit: '50000.00' }, BANK),
        named(OWNER_CAPITAL, { credit: '50000.00' }),
      ]),
    ],
  ];

  it.each(cases)('says no forbidden word for %s', (_label, entryContext) => {
    for (const text of everyString(entryContext)) {
      const lower = text.toLowerCase();
      for (const word of FORBIDDEN_WORDS) {
        expect(lower, `"${text}" leaks "${word.trim()}"`).not.toContain(word);
      }
    }
  });

  it.each(cases)('shows no account code for %s', (_label, entryContext) => {
    // Four consecutive digits standing alone is what an account code
    // looks like in this chart. Amounts never appear here — they travel
    // beside the sentence as a separate field — so any bare 4-digit run
    // in a sentence is a leaked code.
    for (const text of everyString(entryContext)) {
      expect(text, `"${text}" leaks an account code`).not.toMatch(/(?<!\d)\d{4}(?!\d)/);
    }
  });

  it('places exactly one amount slot in every sentence that carries a figure', () => {
    for (const [, entryContext] of cases) {
      const movement = readMovement(entryContext.lines);
      const headline = writeHeadline(entryContext, movement);
      expect(headline.text.split(AMOUNT_TOKEN)).toHaveLength(2);
      expect(headline.amount).not.toBeNull();
      for (const explained of entryContext.lines.map(writeLineExplanation)) {
        expect(explained.sentence.text.split(AMOUNT_TOKEN)).toHaveLength(2);
      }
      // A note is guidance, never a figure — nothing to substitute.
      for (const note of writeNotes(entryContext, movement)) {
        expect(note).not.toContain(AMOUNT_TOKEN);
      }
    }
  });
});
