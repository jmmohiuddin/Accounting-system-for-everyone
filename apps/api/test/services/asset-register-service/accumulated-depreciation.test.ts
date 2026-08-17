import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import type { JournalLineRepository } from '../../../src/repositories/journal-line-repository/types.js';
import {
  ASSET_SOURCE_TYPE,
  accumulatedDepreciationFor,
} from '../../../src/services/asset-register-service/accumulated-depreciation.js';
import { makeAccount } from '../../helpers/account-fixture.js';
import { FakeJournalLineRepository } from '../../helpers/balanced-posting.js';

/**
 * The single source of "how much depreciation has this asset accumulated?"
 * (FR-115, AUD-07), tested on its own because everything that could go
 * wrong with it goes wrong QUIETLY — a wrong answer here does not throw, it
 * just books a wrong gain or loss on a disposal.
 *
 * ── What changed in M12, and why the old first test is gone ────────────
 *
 * This function used to RESOLVE the `ACCUMULATED_DEPRECIATION` role itself
 * and short-circuit to zero when nothing was bound to it — which was right
 * while depreciation did not exist and every asset was tangible, and had a
 * test pinning it ("is zero when no account carries the
 * ACCUMULATED_DEPRECIATION role").
 *
 * That test has been REMOVED rather than adapted, because the behaviour it
 * pinned is gone and the two reasons matter:
 *
 *  1. The role is now in `REQUIRED_ACCOUNT_ROLES`, so a chart without it
 *     fails at BOOT. The unbound state is no longer reachable by a running
 *     system, and a test for it would pin a branch that cannot execute.
 *  2. Resolving by role was WRONG for intangibles. An intangible's
 *     amortization credits ACCUMULATED_AMORTIZATION, so resolving
 *     ACCUMULATED_DEPRECIATION for a patent would find an account with no
 *     lines against that asset, return zero, and compute the disposal
 *     against full original cost — AUD-07 reintroduced for one class of
 *     asset, silently.
 *
 * So the ACCOUNT is now passed in, taken from the asset row where it was
 * pinned by role at acquisition. That is necessarily the same account the
 * depreciation credited, because the posting path reads the same column.
 */

// The id is what matters; the rest of the row is here so the fixture reads
// like the account it represents. Resolution by ROLE happens at
// ACQUISITION now, not here — this function is handed an id.
const ACCUMULATED_DEPRECIATION_ACCOUNT = makeAccount({
  id: 'account-accumulated-depreciation',
  code: '9105',
  name: 'Accumulated Depreciation',
  type: 'ASSET',
  isContra: true,
  systemRole: 'ACCUMULATED_DEPRECIATION',
});

const ACCUMULATED_AMORTIZATION_ACCOUNT = makeAccount({
  id: 'account-accumulated-amortization',
  code: '9108',
  name: 'Accumulated Amortization',
  type: 'ASSET',
  isContra: true,
  systemRole: 'ACCUMULATED_AMORTIZATION',
});

describe('accumulatedDepreciationFor', () => {
  it('is zero when nothing has ever been posted against this asset', async () => {
    const journalLines = new FakeJournalLineRepository();
    const result = await accumulatedDepreciationFor(
      'asset-1',
      ACCUMULATED_DEPRECIATION_ACCOUNT.id,
      journalLines,
    );

    expect(result.toFixed(2)).toBe('0.00');
  });

  it('queries the account it was handed, narrowed to THIS asset by the FR-46 origin stamp', async () => {
    const journalLines = new FakeJournalLineRepository();
    await accumulatedDepreciationFor('asset-1', ACCUMULATED_DEPRECIATION_ACCOUNT.id, journalLines);

    // The narrowing is the whole point. ACCUMULATED_DEPRECIATION is ONE
    // business-wide contra account covering every asset the business owns,
    // so an unnarrowed query would return every asset's depreciation added
    // together — and disposing of a single laptop would wipe the company's
    // entire accumulated depreciation.
    expect(journalLines.queries).toEqual([
      {
        accountId: ACCUMULATED_DEPRECIATION_ACCOUNT.id,
        journalEntry: { sourceType: ASSET_SOURCE_TYPE, sourceId: 'asset-1' },
      },
    ]);
  });

  it('THE CONTRACT: the stamp it filters on is exactly what the depreciation engine posts', async () => {
    // `ASSET_SOURCE_TYPE` is exported from the production module and
    // imported by `depreciation.service.ts` rather than respelled there, so
    // the two cannot drift. This asserts the literal value as well as the
    // reference: a rename of the constant that also renamed what the engine
    // posts would keep both sides agreeing with each other and disagree
    // with every entry already in the ledger.
    expect(ASSET_SOURCE_TYPE).toBe('ASSET');
  });

  it('returns the credit balance planted against this asset', async () => {
    const journalLines = new FakeJournalLineRepository();
    journalLines.plantCredit(ACCUMULATED_DEPRECIATION_ACCOUNT.id, 'asset-1', '60000.00');

    const result = await accumulatedDepreciationFor(
      'asset-1',
      ACCUMULATED_DEPRECIATION_ACCOUNT.id,
      journalLines,
    );

    expect(result.toFixed(2)).toBe('60000.00');
  });

  it('does not attribute another asset’s depreciation to this one', async () => {
    const journalLines = new FakeJournalLineRepository();
    journalLines.plantCredit(ACCUMULATED_DEPRECIATION_ACCOUNT.id, 'asset-other', '60000.00');

    const result = await accumulatedDepreciationFor(
      'asset-1',
      ACCUMULATED_DEPRECIATION_ACCOUNT.id,
      journalLines,
    );

    expect(result.toFixed(2)).toBe('0.00');
  });

  it('reads an INTANGIBLE from its own accumulated-amortization account', async () => {
    // The case that made passing the account id in necessary. The same
    // asset id, the same function, a different account — and only the
    // account the asset itself points at returns the real figure.
    const journalLines = new FakeJournalLineRepository();
    journalLines.plantCredit(ACCUMULATED_AMORTIZATION_ACCOUNT.id, 'patent-1', '90000.00');

    expect(
      (
        await accumulatedDepreciationFor(
          'patent-1',
          ACCUMULATED_AMORTIZATION_ACCOUNT.id,
          journalLines,
        )
      ).toFixed(2),
    ).toBe('90000.00');

    // Asked for the DEPRECIATION account instead, the same patent reports
    // zero — which is precisely the silently-wrong disposal the old
    // role-resolving version would have produced.
    expect(
      (
        await accumulatedDepreciationFor(
          'patent-1',
          ACCUMULATED_DEPRECIATION_ACCOUNT.id,
          journalLines,
        )
      ).toFixed(2),
    ).toBe('0.00');
  });

  it('nets debits against credits — a contra-asset is credit-normal', async () => {
    // Written the correct way round rather than as a bare credit total, so
    // a correcting or reversing entry against this asset nets out instead
    // of inflating the figure.
    const journalLines: JournalLineRepository = {
      create: vi.fn(),
      findManyWithEntryDate: vi.fn(),
      aggregateDebitCredit: vi.fn(async () => ({
        debit: new Prisma.Decimal('5000.00'),
        credit: new Prisma.Decimal('60000.00'),
      })),
    };

    const result = await accumulatedDepreciationFor(
      'asset-1',
      ACCUMULATED_DEPRECIATION_ACCOUNT.id,
      journalLines,
    );

    // 60,000.00 credited - 5,000.00 debited = 55,000.00.
    expect(result.toFixed(2)).toBe('55000.00');
  });

  it('rethrows a ledger failure rather than reading it as "therefore zero"', async () => {
    // Reading a database error as zero would turn an outage into a silently
    // wrong gain or loss on a real disposal — exactly the class of defect
    // this module exists to remove. Nothing here catches anything.
    const journalLines: JournalLineRepository = {
      create: vi.fn(),
      findManyWithEntryDate: vi.fn(),
      aggregateDebitCredit: vi.fn(async () => {
        throw new Error('the database is on fire');
      }),
    };

    await expect(
      accumulatedDepreciationFor('asset-1', ACCUMULATED_DEPRECIATION_ACCOUNT.id, journalLines),
    ).rejects.toThrow('the database is on fire');
  });
});
