import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import type { AccountRole } from '@prisma/client';
import { AppError } from '../../../src/errors/AppError.js';
import { AccountRoleNotBoundError } from '../../../src/services/account-resolver/account-resolver.service.js';
import type { AccountResolver } from '../../../src/services/account-resolver/types.js';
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
 * Read `accumulated-depreciation.ts`'s own file comment first: it explains
 * why the figure is zero today and what a future depreciation engine must
 * do to make it non-zero. This file is where that contract is pinned.
 */

// Deliberately not the seeded code — resolution is by ROLE (R-11), so the
// code can be anything.
const ACCUMULATED_DEPRECIATION_ACCOUNT = makeAccount({
  id: 'account-accumulated-depreciation',
  code: '9105',
  name: 'Accumulated Depreciation',
  type: 'ASSET',
  isContra: true,
  systemRole: 'ACCUMULATED_DEPRECIATION',
});

function resolverBinding(account: ReturnType<typeof makeAccount> | null): AccountResolver {
  return {
    resolve: vi.fn(async (role: AccountRole) => {
      if (role === 'ACCUMULATED_DEPRECIATION' && account) return account;
      throw new AccountRoleNotBoundError([role]);
    }),
    resolveForOwner: vi.fn(),
    resolveMany: vi.fn(),
    verifyRolesBound: vi.fn(),
  };
}

describe('accumulatedDepreciationFor', () => {
  it('is zero when no account carries the ACCUMULATED_DEPRECIATION role', async () => {
    // Today's actual chart: prisma/seed.ts binds DEPRECIATION_EXPENSE and
    // nothing else. A chart with no accumulated-depreciation account cannot
    // have recorded any accumulated depreciation, so zero is the correct
    // ANSWER here, not a fallback — and crucially it must not throw, or
    // every disposal on every existing deployment would break.
    const journalLines = new FakeJournalLineRepository();
    const result = await accumulatedDepreciationFor('asset-1', resolverBinding(null), journalLines);

    expect(result.toFixed(2)).toBe('0.00');
    // It did not go looking in the ledger either — there was no account to
    // look in.
    expect(journalLines.queries).toEqual([]);
  });

  it('is zero when the account exists but nothing has ever been posted to it', async () => {
    // The other reason it is zero today: no code path in this codebase
    // posts depreciation at all.
    const journalLines = new FakeJournalLineRepository();
    const result = await accumulatedDepreciationFor(
      'asset-1',
      resolverBinding(ACCUMULATED_DEPRECIATION_ACCOUNT),
      journalLines,
    );

    expect(result.toFixed(2)).toBe('0.00');
  });

  it('queries the role-bound account, narrowed to THIS asset by the FR-46 origin stamp', async () => {
    const journalLines = new FakeJournalLineRepository();
    await accumulatedDepreciationFor(
      'asset-1',
      resolverBinding(ACCUMULATED_DEPRECIATION_ACCOUNT),
      journalLines,
    );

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

  it('returns the credit balance planted against this asset', async () => {
    const journalLines = new FakeJournalLineRepository();
    journalLines.plantCredit(ACCUMULATED_DEPRECIATION_ACCOUNT.id, 'asset-1', '60000.00');

    const result = await accumulatedDepreciationFor(
      'asset-1',
      resolverBinding(ACCUMULATED_DEPRECIATION_ACCOUNT),
      journalLines,
    );

    expect(result.toFixed(2)).toBe('60000.00');
  });

  it('does not attribute another asset’s depreciation to this one', async () => {
    const journalLines = new FakeJournalLineRepository();
    journalLines.plantCredit(ACCUMULATED_DEPRECIATION_ACCOUNT.id, 'asset-other', '60000.00');

    const result = await accumulatedDepreciationFor(
      'asset-1',
      resolverBinding(ACCUMULATED_DEPRECIATION_ACCOUNT),
      journalLines,
    );

    expect(result.toFixed(2)).toBe('0.00');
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
      resolverBinding(ACCUMULATED_DEPRECIATION_ACCOUNT),
      journalLines,
    );

    // 60,000.00 credited - 5,000.00 debited = 55,000.00.
    expect(result.toFixed(2)).toBe('55000.00');
  });

  it('rethrows a failure that is NOT "the role is unbound"', async () => {
    // The catch must be surgical. Reading a database error as "therefore
    // zero" would turn an outage into a silently wrong gain or loss on a
    // real disposal — exactly the class of defect this module exists to
    // remove.
    const boom = new AppError({
      message: 'the database is on fire',
      statusCode: 500,
      code: 'DATABASE_UNAVAILABLE',
    });
    const resolver: AccountResolver = {
      resolve: vi.fn(async () => {
        throw boom;
      }),
      resolveForOwner: vi.fn(),
      resolveMany: vi.fn(),
      verifyRolesBound: vi.fn(),
    };

    await expect(
      accumulatedDepreciationFor('asset-1', resolver, new FakeJournalLineRepository()),
    ).rejects.toThrow('the database is on fire');
  });
});
