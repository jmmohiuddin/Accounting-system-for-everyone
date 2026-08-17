import type { Prisma } from '@prisma/client';
import { PrismaAccountRepository } from '../../src/repositories/account-repository/account.repository.js';
import { PrismaEntityTagRepository } from '../../src/repositories/entity-tag-repository/entity-tag.repository.js';
import { PrismaFiscalPeriodRepository } from '../../src/repositories/fiscal-period-repository/fiscal-period.repository.js';
import { PrismaFounderRepository } from '../../src/repositories/founder-repository/founder.repository.js';
import { PrismaJournalLineRepository } from '../../src/repositories/journal-line-repository/journal-line.repository.js';
import { PrismaJournalRepository } from '../../src/repositories/journal-repository/journal.repository.js';
import { PrismaJournalUnitOfWork } from '../../src/repositories/journal-unit-of-work/journal-unit-of-work.js';
import { PrismaMoneyAccountRepository } from '../../src/repositories/money-account-repository/money-account.repository.js';
import { PrismaPolicyRepository } from '../../src/repositories/policy-repository/policy.repository.js';
import { PrismaReferenceNumberRepository } from '../../src/repositories/reference-number-repository/reference-number.repository.js';
import { PrismaReportRepository } from '../../src/repositories/report-repository/report.repository.js';
import { PrismaTagRepository } from '../../src/repositories/tag-repository/tag.repository.js';
import { AccountResolverImpl } from '../../src/services/account-resolver/account-resolver.service.js';
import { txAsClient } from './tx-as-client.js';

/**
 * One Prisma-backed repository instance per aggregate, all scoped to the
 * SAME open test transaction -- so every repository call a service under
 * test makes is visible to, and rolled back by, that test's own
 * `withRollback` wrapper. Every repository except the Unit of Work is
 * constructed directly with `tx` (a real Prisma.TransactionClient, which
 * every repository's QueryClient type already accepts); the Unit of Work
 * needs `txAsClient(tx)` specifically because it calls `.$transaction`,
 * which only a top-level PrismaClient (or txAsClient's shim, which runs
 * the callback against this same tx instead of opening a real nested
 * transaction) exposes.
 *
 * `accountResolver` is not a repository but belongs here for the same
 * reason: it is how every engine now finds a system account (TR-COA-01),
 * and a resolver built on the global repository would read committed rows
 * a test's own uncommitted chart edits are invisible to — see the
 * archived-account case in account-resolver.service.test.ts.
 */
export function txRepositories(tx: Prisma.TransactionClient) {
  const accounts = new PrismaAccountRepository(tx);
  return {
    accounts,
    accountResolver: new AccountResolverImpl(accounts),
    founders: new PrismaFounderRepository(tx),
    moneyAccounts: new PrismaMoneyAccountRepository(tx),
    journal: new PrismaJournalRepository(tx),
    journalLines: new PrismaJournalLineRepository(tx),
    reports: new PrismaReportRepository(tx),
    referenceNumbers: new PrismaReferenceNumberRepository(tx),
    fiscalPeriods: new PrismaFiscalPeriodRepository(tx),
    policies: new PrismaPolicyRepository(tx),
    tags: new PrismaTagRepository(tx),
    entityTags: new PrismaEntityTagRepository(tx),
    unitOfWork: new PrismaJournalUnitOfWork(txAsClient(tx)),
  };
}
