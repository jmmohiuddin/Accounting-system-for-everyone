import type { PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { PrismaAccountRepository } from '../account-repository/account.repository.js';
import { PrismaClientRepository } from '../client-repository/client.repository.js';
import { PrismaFiscalPeriodRepository } from '../fiscal-period-repository/fiscal-period.repository.js';
import { PrismaJournalLineRepository } from '../journal-line-repository/journal-line.repository.js';
import { PrismaJournalRepository } from '../journal-repository/journal.repository.js';
import { PrismaMoneyAccountRepository } from '../money-account-repository/money-account.repository.js';
import { runSerializableWrite } from '../shared/serializable-write.js';
import { PrismaVendorRepository } from '../vendor-repository/vendor.repository.js';
import type { ImportUnitOfWork, ImportWriteContext } from './types.js';

export class PrismaImportUnitOfWork implements ImportUnitOfWork {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async runSerializable<T>(fn: (ctx: ImportWriteContext) => Promise<T>): Promise<T> {
    return runSerializableWrite(
      this.db,
      (tx) => ({
        journalRepository: new PrismaJournalRepository(tx),
        journalLineRepository: new PrismaJournalLineRepository(tx),
        accountRepository: new PrismaAccountRepository(tx),
        clientRepository: new PrismaClientRepository(tx),
        vendorRepository: new PrismaVendorRepository(tx),
        moneyAccountRepository: new PrismaMoneyAccountRepository(tx),
        fiscalPeriodRepository: new PrismaFiscalPeriodRepository(tx),
      }),
      fn,
    );
  }
}

export const importUnitOfWork = new PrismaImportUnitOfWork();
