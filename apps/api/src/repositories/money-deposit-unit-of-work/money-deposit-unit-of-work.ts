import type { PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { runSerializableWrite } from '../shared/serializable-write.js';
import { PrismaJournalRepository } from '../journal-repository/journal.repository.js';
import { PrismaJournalLineRepository } from '../journal-line-repository/journal-line.repository.js';
import { PrismaMoneyDepositRepository } from '../money-deposit-repository/money-deposit.repository.js';
import type { MoneyDepositUnitOfWork, MoneyDepositWriteContext } from './types.js';

export class PrismaMoneyDepositUnitOfWork implements MoneyDepositUnitOfWork {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async runSerializable<T>(fn: (ctx: MoneyDepositWriteContext) => Promise<T>): Promise<T> {
    return runSerializableWrite(
      this.db,
      (tx) => ({
        journalRepository: new PrismaJournalRepository(tx),
        journalLineRepository: new PrismaJournalLineRepository(tx),
        moneyDepositRepository: new PrismaMoneyDepositRepository(tx),
      }),
      fn,
    );
  }
}

export const moneyDepositUnitOfWork = new PrismaMoneyDepositUnitOfWork();
