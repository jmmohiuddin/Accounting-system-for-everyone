import { Prisma, type PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { PrismaJournalRepository } from '../journal-repository/journal.repository.js';
import { PrismaJournalLineRepository } from '../journal-line-repository/journal-line.repository.js';
import { PrismaMoneyDepositRepository } from '../money-deposit-repository/money-deposit.repository.js';
import type { MoneyDepositUnitOfWork, MoneyDepositWriteContext } from './types.js';

export class PrismaMoneyDepositUnitOfWork implements MoneyDepositUnitOfWork {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async runSerializable<T>(fn: (ctx: MoneyDepositWriteContext) => Promise<T>): Promise<T> {
    return this.db.$transaction(
      async (tx) =>
        fn({
          journalRepository: new PrismaJournalRepository(tx),
          journalLineRepository: new PrismaJournalLineRepository(tx),
          moneyDepositRepository: new PrismaMoneyDepositRepository(tx),
        }),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}

export const moneyDepositUnitOfWork = new PrismaMoneyDepositUnitOfWork();
