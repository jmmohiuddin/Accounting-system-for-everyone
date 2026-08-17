import type { Prisma, PrismaClient } from '@prisma/client';
import { generateId } from '../../../src/lib/id.js';
import { PrismaAccountRepository } from '../../../src/repositories/account-repository/account.repository.js';
import { PrismaCloseChecklistRepository } from '../../../src/repositories/close-checklist-repository/close-checklist.repository.js';
import { PrismaCloseRunRepository } from '../../../src/repositories/close-run-repository/close-run.repository.js';
import { PrismaCloseUnitOfWork } from '../../../src/repositories/close-unit-of-work/close-unit-of-work.js';
import { PrismaFiscalPeriodRepository } from '../../../src/repositories/fiscal-period-repository/fiscal-period.repository.js';
import { PrismaFounderRepository } from '../../../src/repositories/founder-repository/founder.repository.js';
import { PrismaJournalLineRepository } from '../../../src/repositories/journal-line-repository/journal-line.repository.js';
import { PrismaJournalUnitOfWork } from '../../../src/repositories/journal-unit-of-work/journal-unit-of-work.js';
import { PrismaMoneyAccountRepository } from '../../../src/repositories/money-account-repository/money-account.repository.js';
import { PrismaStatementImportRepository } from '../../../src/repositories/statement-import-repository/statement-import.repository.js';
import { BalanceEngineImpl } from '../../../src/services/balance-engine/balance-engine.service.js';
import { CloseServiceImpl } from '../../../src/services/close-service/close.service.js';
import { JournalPostingServiceImpl } from '../../../src/services/journal-posting/journal-posting.service.js';
import type { EventPublisher } from '../../../src/events/event-bus.js';
import type { NfosEvent } from '../../../src/events/catalog.js';
import { txAsClient } from '../../helpers/tx-as-client.js';

/**
 * A CloseServiceImpl wired entirely to ONE open test transaction, so every
 * read and write it makes is visible to, and rolled back by, the test's own
 * `withRollback` wrapper. Same construction as test/helpers/tx-repositories.ts,
 * assembled here because Close Service needs a wider set than that helper
 * exposes and because two of its dependencies (Balance Engine, Account
 * Resolver) are services rather than repositories.
 */
export function recordingEvents(): EventPublisher & { events: NfosEvent[] } {
  const events: NfosEvent[] = [];
  return {
    events,
    publish: (event: NfosEvent) => {
      events.push(event);
    },
  };
}

/**
 * `txAsClient`, but each `$transaction(fn)` is wrapped in a real PostgreSQL
 * SAVEPOINT, released on success and rolled back on failure.
 *
 * Needed for exactly one thing, and it is the thing TR-CLO-01 is about:
 * proving that a failed post-close verification ROLLS BACK the closing
 * entries. Plain `txAsClient` runs the callback against the test's own
 * transaction and simply rethrows, so the partial writes would still be
 * there — a test built on it could assert the error and would silently
 * prove nothing about the rollback, which is the half that matters.
 */
export function savepointTxAsClient(tx: Prisma.TransactionClient): PrismaClient {
  let depth = 0;
  return new Proxy(tx as unknown as PrismaClient, {
    get(target, prop, receiver) {
      if (prop === '$transaction') {
        return async (fn: unknown) => {
          if (typeof fn !== 'function') {
            throw new Error('savepointTxAsClient: array-form $transaction is not supported');
          }
          const savepoint = `nfos_close_sp_${++depth}`;
          await tx.$executeRawUnsafe(`SAVEPOINT ${savepoint}`);
          try {
            const result = await (fn as (t: Prisma.TransactionClient) => Promise<unknown>)(tx);
            await tx.$executeRawUnsafe(`RELEASE SAVEPOINT ${savepoint}`);
            return result;
          } catch (error) {
            await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${savepoint}`);
            throw error;
          }
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

export function makeCloseService(
  tx: Prisma.TransactionClient,
  events: EventPublisher = recordingEvents(),
  options: {
    /** Use SAVEPOINT-backed nested transactions, so a thrown error really
     * undoes the writes made inside `runSerializable`. */
    savepoints?: boolean;
    /** Swap the unit of work entirely — for tests that need to fault-inject
     * into the write context (see close.service.test.ts). */
    unitOfWork?: (client: PrismaClient) => ConstructorParameters<typeof CloseServiceImpl>[0];
  } = {},
): CloseServiceImpl {
  const client = options.savepoints ? savepointTxAsClient(tx) : txAsClient(tx);
  const accounts = new PrismaAccountRepository(tx);
  const moneyAccounts = new PrismaMoneyAccountRepository(tx);
  const founders = new PrismaFounderRepository(tx);
  const journalLines = new PrismaJournalLineRepository(tx);

  return new CloseServiceImpl(
    options.unitOfWork ? options.unitOfWork(client) : new PrismaCloseUnitOfWork(client),
    new PrismaFiscalPeriodRepository(tx),
    new PrismaCloseRunRepository(tx),
    new PrismaCloseChecklistRepository(tx),
    moneyAccounts,
    new PrismaStatementImportRepository(tx),
    new BalanceEngineImpl(accounts, moneyAccounts, founders, journalLines),
    // The Journal Posting Service the close uses only ever goes through
    // postWithinTransaction/reverseWithinTransaction, so its own unit of
    // work is never opened — it is supplied anyway so the object is whole.
    new JournalPostingServiceImpl(new PrismaJournalUnitOfWork(client), recordingEvents()),
    events,
  );
}

/**
 * A MONTHLY fiscal period, created inside the test transaction.
 *
 * The seeded chart holds exactly one period and it is a whole statutory
 * YEAR (2026-07-01 to 2027-06-30), while FR-140 and PRD §17.6 describe a
 * MONTH-end close — so a monthly period here is a shorter row nested inside
 * the yearly one, and a September date is contained by BOTH.
 *
 * That nesting is DELIBERATELY still legal. The `fiscal_periods_no_overlap_*`
 * constraints forbid two periods of the same `period_type` from overlapping,
 * and permit a MONTH grid inside a YEAR one — which is exactly this
 * arrangement. `period_type` is left to its column default of MONTH here,
 * which is what makes the row nest rather than collide.
 *
 * The overlap is resolved the same way in both places that matter: Trigger 10
 * picks the SHORTEST period containing the date (`ORDER BY (period_end -
 * period_start) ASC, period_start DESC LIMIT 1`), and
 * FiscalPeriodRepository.findContaining orders identically. Most specific
 * wins, so a September posting is governed by the September period, which is
 * what these tests depend on.
 */
export async function createMonthlyPeriod(
  tx: Prisma.TransactionClient,
  periodStart: Date,
  periodEnd: Date,
) {
  return tx.fiscalPeriod.create({
    data: { id: generateId(), periodStart, periodEnd, status: 'OPEN' },
  });
}

export function utcDate(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}
