import { describe, expect, it } from 'vitest';
import { isLiveDatabaseAvailable, withRollback } from '../helpers/db-test.js';

const dbAvailable = await isLiveDatabaseAvailable();

/**
 * THE CHART HAS FIVE ACCOUNT TYPES AND NO SIXTH (TRD §4.3).
 *
 * This asserts against `pg_enum` — the database's own catalogue — not
 * against the Prisma schema or the generated client. A migration that
 * failed to remove the value, a database restored from a pre-migration
 * dump, or a hand-run `ALTER TYPE … ADD VALUE` would all leave the source
 * files saying five and the ledger holding six, and every consumer in the
 * system reads the ledger.
 *
 * WHY A SIXTH TYPE IS A CORRECTNESS PROBLEM, not a tidiness one:
 *
 * The set of temporary accounts is expressed three times, independently and
 * on purpose (principle A4) — in the Income Statement, in the period close,
 * and in INV-09/INV-15 in the verification engine. Each writes it as
 * `type IN (REVENUE, EXPENSE)`. That triangulation only detects a bug while
 * the three describe the SAME set.
 *
 * A sixth type does not join the set; it lands in some of the three and not
 * others. That is precisely what `OTHER` did: the Income Statement counted
 * it in net income while the close never swept it and INV-09 re-derived net
 * income the close's way. The published profit and the movement in retained
 * earnings differed by every gain on disposal, every interest receipt and
 * every other-income deposit; the difference stayed in the account, rode
 * forward into the next year and compounded; and all three checks reported
 * that the books were correct, because two of them shared the wrong
 * definition and the third was never consulted about it.
 *
 * So: a new account type is not a schema change. It is a change to what
 * "net income" means, and it has to be made in all three places at once or
 * in none.
 */
describe.runIf(dbAvailable)('AccountType has exactly the five types (TRD §4.3)', () => {
  it('pg_enum holds ASSET, LIABILITY, EQUITY, REVENUE, EXPENSE — in that order, and nothing else', async () => {
    await withRollback(async (tx) => {
      const labels = await tx.$queryRaw<{ enumlabel: string }[]>`
        SELECT e.enumlabel
          FROM pg_enum e
          JOIN pg_type t ON t.oid = e.enumtypid
         WHERE t.typname = 'AccountType'
         ORDER BY e.enumsortorder
      `;
      expect(labels.map((row) => row.enumlabel)).toEqual([
        'ASSET',
        'LIABILITY',
        'EQUITY',
        'REVENUE',
        'EXPENSE',
      ]);
    });
  });

  it('no account is left on a type outside those five, and the four ex-OTHER accounts are where §4.3 puts them', async () => {
    await withRollback(async (tx) => {
      // By ROLE, never by code (TR-COA-01) — a business may renumber its
      // whole chart and this must still be checking the right accounts.
      const accounts = await tx.account.findMany({
        where: {
          systemRole: {
            in: ['INCOME_SUMMARY', 'GAIN_ON_DISPOSAL', 'OTHER_INCOME', 'INTEREST_INCOME'],
          },
        },
        select: { systemRole: true, type: true, incomeStatementClass: true },
        orderBy: { code: 'asc' },
      });

      const byRole = new Map(accounts.map((a) => [a.systemRole, a]));

      // The clearing account: EQUITY, so the close sweeps THROUGH it rather
      // than sweeping it. Were it REVENUE, closing entry 1 would try to
      // close Income Summary into itself.
      expect(byRole.get('INCOME_SUMMARY')?.type).toBe('EQUITY');

      // The three income accounts: REVENUE, so the close sweeps them into
      // equity — and NON_OPERATING, so reporting them does not promote a
      // one-off gain into sales and flatter the gross margin (F-34).
      for (const role of ['GAIN_ON_DISPOSAL', 'OTHER_INCOME', 'INTEREST_INCOME'] as const) {
        expect(byRole.get(role)?.type, role).toBe('REVENUE');
        expect(byRole.get(role)?.incomeStatementClass, role).toBe('NON_OPERATING');
      }
    });
  });
});
