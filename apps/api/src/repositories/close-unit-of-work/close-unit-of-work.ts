import type { PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { runSerializableWrite } from '../shared/serializable-write.js';
import { PrismaAccountRepository } from '../account-repository/account.repository.js';
import { PrismaCloseChecklistRepository } from '../close-checklist-repository/close-checklist.repository.js';
import { PrismaCloseRunRepository } from '../close-run-repository/close-run.repository.js';
import { PrismaFiscalPeriodRepository } from '../fiscal-period-repository/fiscal-period.repository.js';
import { PrismaFounderRepository } from '../founder-repository/founder.repository.js';
import { PrismaJournalLineRepository } from '../journal-line-repository/journal-line.repository.js';
import { PrismaJournalRepository } from '../journal-repository/journal.repository.js';
import { PrismaMoneyAccountRepository } from '../money-account-repository/money-account.repository.js';
import { AccountResolverImpl } from '../../services/account-resolver/account-resolver.service.js';
import { BalanceEngineImpl } from '../../services/balance-engine/balance-engine.service.js';
import type { CloseUnitOfWork, CloseWriteContext } from './types.js';

export class PrismaCloseUnitOfWork implements CloseUnitOfWork {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async runSerializable<T>(fn: (ctx: CloseWriteContext) => Promise<T>): Promise<T> {
    return runSerializableWrite(
      this.db,
      (tx) => {
        const accountRepository = new PrismaAccountRepository(tx);
        const founderRepository = new PrismaFounderRepository(tx);
        const journalLineRepository = new PrismaJournalLineRepository(tx);
        return {
          journalRepository: new PrismaJournalRepository(tx),
          journalLineRepository,
          accountRepository,
          founderRepository,
          fiscalPeriodRepository: new PrismaFiscalPeriodRepository(tx),
          closeRunRepository: new PrismaCloseRunRepository(tx),
          closeChecklistRepository: new PrismaCloseChecklistRepository(tx),
          // Production classes, tx-scoped repositories -- see the interface
          // doc for why these two services live in a write context at all.
          balanceEngine: new BalanceEngineImpl(
            accountRepository,
            new PrismaMoneyAccountRepository(tx),
            founderRepository,
            journalLineRepository,
          ),
          accountResolver: new AccountResolverImpl(accountRepository),
        };
      },
      fn,
    );
  }
}

export const closeUnitOfWork = new PrismaCloseUnitOfWork();
