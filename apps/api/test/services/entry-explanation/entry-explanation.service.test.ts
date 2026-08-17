import { describe, expect, it } from 'vitest';
import { Prisma, type MoneyAccountType } from '@prisma/client';
import { generateId } from '../../../src/lib/id.js';
import { NotFoundError } from '../../../src/errors/AppError.js';
import { PrismaEntryContextRepository } from '../../../src/repositories/entry-context-repository/entry-context.repository.js';
import { BalanceEngineImpl } from '../../../src/services/balance-engine/balance-engine.service.js';
import { EntryExplanationServiceImpl } from '../../../src/services/entry-explanation/entry-explanation.service.js';
import { JournalPostingServiceImpl } from '../../../src/services/journal-posting/journal-posting.service.js';
import { accountRoleForMoneyAccountType } from '../../../src/services/shared/money-location-gl.js';
import {
  checkDeferredConstraintsNow,
  createTestClient,
  createTestMoneyAccount,
  getSeededFounders,
  insertInvoice,
  isLiveDatabaseAvailable,
  withRollback,
} from '../../helpers/db-test.js';
import { txRepositories } from '../../helpers/tx-repositories.js';

/**
 * The half of the confirmation layer that cannot be proven without a
 * database: that the words are attached to the entry that was really
 * posted, and that the balances are the ones the ledger would give any
 * other reader.
 *
 * The suite is written around one rule (PRD §23.1, TR-TXN-03): the
 * explanation is generated from the STORED entry, never from the input
 * that created it. Every test below therefore throws the posting input
 * away and passes nothing but an id.
 */

const dbAvailable = await isLiveDatabaseAvailable();

/**
 * A Money Location cannot go negative (BR-19, enforced by the database),
 * so any test that spends money has to put some there first. Posted as a
 * capital contribution because that is the honest way money arrives in a
 * business that has none yet.
 */
async function fundMoneyLocation(
  tx: Prisma.TransactionClient,
  built: ReturnType<typeof services>,
  founderId: string,
  moneyAccount: { id: string; type: MoneyAccountType },
  amount: string,
): Promise<void> {
  const gl = await built.repos.accountResolver.resolve(
    accountRoleForMoneyAccountType(moneyAccount.type),
  );
  const capital = await tx.account.findFirstOrThrow({
    where: { founderId, equitySubtype: 'CAPITAL' },
  });
  await built.posting.post({
    entryType: 'CAPITAL_CONTRIBUTION',
    createdByFounderId: founderId,
    lines: [
      { accountId: gl.id, debit: amount, moneyAccountId: moneyAccount.id },
      { accountId: capital.id, credit: amount, founderId },
    ],
  });
}

function services(tx: Prisma.TransactionClient) {
  const repos = txRepositories(tx);
  return {
    repos,
    posting: new JournalPostingServiceImpl(repos.unitOfWork),
    explanations: new EntryExplanationServiceImpl(
      new PrismaEntryContextRepository(tx),
      new BalanceEngineImpl(
        repos.accounts,
        repos.moneyAccounts,
        repos.founders,
        repos.journalLines,
      ),
    ),
  };
}

describe.skipIf(!dbAvailable)('EntryExplanationServiceImpl (live database)', () => {
  it('explains an expense from the posted entry, not from the input that created it', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx, { name: 'City Bank current' });
      const built = services(tx);
      const { repos, posting, explanations } = built;
      const bankGL = await repos.accountResolver.resolve('BANK');
      const officeExpense = await repos.accountResolver.resolve('OFFICE_EXPENSE');
      await fundMoneyLocation(tx, built, maruf.id, bank, '20000.00');

      const posted = await posting.post({
        entryType: 'EXPENSE',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: officeExpense.id, debit: '4500.00' },
          { accountId: bankGL.id, credit: '4500.00', moneyAccountId: bank.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      // Everything from here on knows ONLY the id. The amounts, the
      // account, the Money Location — all of it has to come back out of
      // the ledger, or this test cannot pass.
      const explanation = await explanations.explain(posted.id);

      // Cross-checked against the lines as a THIRD reader sees them, not
      // against the literals used above: this is the assertion that the
      // words describe the stored entry.
      const storedLines = await tx.journalLine.findMany({
        where: { journalEntryId: posted.id },
      });
      const storedTotal = storedLines.reduce((sum, l) => sum.plus(l.debit), new Prisma.Decimal(0));

      expect(explanation.entryId).toBe(posted.id);
      expect(explanation.referenceNumber).toBe(posted.referenceNumber);
      expect(explanation.headline.text).toBe('You paid {amount} from City Bank current.');
      expect(explanation.headline.amount?.toFixed(2)).toBe(storedTotal.toFixed(2));
      expect(explanation.moneyLocationName).toBe('City Bank current');
      expect(explanation.categoryName).toBe(officeExpense.name);

      // Every posted line is explained, and every explained figure is a
      // figure that is actually on a line.
      expect(explanation.lines).toHaveLength(storedLines.length);
      for (const explained of explanation.lines) {
        const stored = storedLines.find((l) => l.id === explained.lineId);
        expect(stored).toBeDefined();
        const storedAmount = stored!.debit.greaterThan(stored!.credit)
          ? stored!.debit.minus(stored!.credit)
          : stored!.credit.minus(stored!.debit);
        expect(explained.amount.toFixed(2)).toBe(storedAmount.toFixed(2));
        expect(explained.accountName).not.toBe('');
      }
    });
  });

  it('cannot describe a figure the form supplied but the ledger never stored', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx, { name: 'City Bank current' });
      const built = services(tx);
      const { repos, posting, explanations } = built;
      const bankGL = await repos.accountResolver.resolve('BANK');
      const officeExpense = await repos.accountResolver.resolve('OFFICE_EXPENSE');
      await fundMoneyLocation(tx, built, maruf.id, bank, '20000.00');

      // The shape of the bug this whole design exists to make
      // impossible: a form that says one thing and a posting that does
      // another. Only the posting can reach the explanation.
      const whatTheFormClaimed = { amount: '999999.00', where: 'Some other account' };

      const posted = await posting.post({
        entryType: 'EXPENSE',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: officeExpense.id, debit: '4500.00' },
          { accountId: bankGL.id, credit: '4500.00', moneyAccountId: bank.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const explanation = await explanations.explain(posted.id);
      const everyString = JSON.stringify(explanation);

      expect(everyString).not.toContain(whatTheFormClaimed.amount);
      expect(everyString).not.toContain(whatTheFormClaimed.where);
      expect(explanation.headline.amount?.toFixed(2)).toBe('4500.00');
    });
  });

  it('reports the resulting balance the Balance Engine itself would report', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx, { name: 'City Bank current' });
      const { repos, posting, explanations } = services(tx);
      const bankGL = await repos.accountResolver.resolve('BANK');
      const capital = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'CAPITAL' },
      });
      const balances = new BalanceEngineImpl(
        repos.accounts,
        repos.moneyAccounts,
        repos.founders,
        repos.journalLines,
      );

      const posted = await posting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '50000.00', moneyAccountId: bank.id },
          { accountId: capital.id, credit: '50000.00', founderId: maruf.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const explanation = await explanations.explain(posted.id);
      const moneyBalance = explanation.balances.find(
        (b) => b.scope === 'MONEY_LOCATION' && b.moneyAccountId === bank.id,
      );

      expect(moneyBalance).toBeDefined();
      expect(moneyBalance!.balance.toFixed(2)).toBe(
        (await balances.getMoneyAccountBalance(bank.id)).toFixed(2),
      );
      expect(moneyBalance!.sentence.text).toBe('Your City Bank current balance is now {amount}.');
      // The money location's own GL account is never repeated as a
      // second, chart-worded version of the same fact.
      expect(explanation.balances.filter((b) => b.accountId === bankGL.id)).toHaveLength(0);
    });
  });

  it('recognises a receipt against an invoice and says it is not new income', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx, { name: 'City Bank current' });
      const { repos, posting, explanations } = services(tx);
      const bankGL = await repos.accountResolver.resolve('BANK');
      const receivable = await repos.accountResolver.resolve('ACCOUNTS_RECEIVABLE');
      const revenue = await repos.accountResolver.resolve('SALES_REVENUE');

      const client = await createTestClient(tx, { name: 'Acme Ltd' });
      const invoice = await insertInvoice(tx, {
        clientId: client.id,
        revenueAccountId: revenue.id,
        createdByFounderId: maruf.id,
        subtotal: '25000.00',
      });

      const posted = await posting.post({
        entryType: 'REVENUE',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '25000.00', moneyAccountId: bank.id },
          { accountId: receivable.id, credit: '25000.00' },
        ],
      });
      // The Receipt row is what makes this a receipt rather than a
      // generic money-in — exactly the link the register itself writes.
      await tx.receipt.create({
        data: {
          id: generateId(),
          invoiceId: invoice.id,
          amount: '25000.00',
          moneyAccountId: bank.id,
          receivedDate: new Date(),
          journalEntryId: posted.id,
          createdByFounderId: maruf.id,
        },
      });
      await checkDeferredConstraintsNow(tx);

      const explanation = await explanations.explain(posted.id);

      expect(explanation.headline.text).toBe(
        'Acme Ltd paid you {amount}, and it went into City Bank current.',
      );
      expect(explanation.party).toEqual({ kind: 'CLIENT', id: client.id, name: 'Acme Ltd' });
      expect(explanation.notes).toContain(
        "This isn't new income — you already counted this sale when you invoiced. This is the money arriving.",
      );
    });
  });

  it('explains a transfer as money that only changed place', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx, { name: 'City Bank current' });
      const cash = await createTestMoneyAccount(tx, { type: 'CASH', name: 'Petty cash box' });
      const built = services(tx);
      const { repos, posting, explanations } = built;
      const bankGL = await repos.accountResolver.resolve('BANK');
      const cashGL = await repos.accountResolver.resolve('CASH');
      await fundMoneyLocation(tx, built, maruf.id, bank, '20000.00');

      const posted = await posting.post({
        entryType: 'TRANSFER',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: cashGL.id, debit: '10000.00', moneyAccountId: cash.id },
          { accountId: bankGL.id, credit: '10000.00', moneyAccountId: bank.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const explanation = await explanations.explain(posted.id);

      expect(explanation.headline.text).toBe(
        'You moved {amount} from City Bank current to Petty cash box.',
      );
      expect(explanation.headline.amount?.toFixed(2)).toBe('10000.00');
      expect(explanation.categoryName).toBeNull();
      expect(explanation.notes.join(' ')).toContain('not income and it is not an expense');
      // Both ends report where they now stand — a transfer's whole point
      // is that two places changed.
      expect(explanation.balances.filter((b) => b.scope === 'MONEY_LOCATION')).toHaveLength(2);
    });
  });

  it('refuses an id that names no entry, rather than inventing an explanation', async () => {
    await withRollback(async (tx) => {
      const { explanations } = services(tx);
      await expect(explanations.explain(generateId())).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  it('says nothing an accountant would recognise as jargon, on real postings', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx, { name: 'City Bank current' });
      const built = services(tx);
      const { repos, posting, explanations } = built;
      const bankGL = await repos.accountResolver.resolve('BANK');
      const officeExpense = await repos.accountResolver.resolve('OFFICE_EXPENSE');
      await fundMoneyLocation(tx, built, maruf.id, bank, '20000.00');

      const posted = await posting.post({
        entryType: 'EXPENSE',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: officeExpense.id, debit: '4500.00' },
          { accountId: bankGL.id, credit: '4500.00', moneyAccountId: bank.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const explanation = await explanations.explain(posted.id);
      const sentences = [
        explanation.headline.text,
        ...explanation.notes,
        ...explanation.lines.map((l) => l.sentence.text),
        ...explanation.balances.map((b) => b.sentence.text),
      ];

      // The seeded chart's own account NAMES are excluded from this
      // sweep on purpose — they are the business's words, and Simple
      // Mode is required to show them. What must never appear is
      // vocabulary this service supplied.
      for (const sentence of sentences) {
        const supplied = sentence
          .replace(officeExpense.name, '')
          .replace(bankGL.name, '')
          .toLowerCase();
        for (const word of ['debit', 'credit', 'journal', 'ledger', 'posting']) {
          expect(supplied, `"${sentence}" leaks "${word}"`).not.toContain(word);
        }
        expect(sentence.replace(officeExpense.name, '').replace(bankGL.name, '')).not.toMatch(
          /(?<!\d)\d{4}(?!\d)/,
        );
      }
    });
  });
});
