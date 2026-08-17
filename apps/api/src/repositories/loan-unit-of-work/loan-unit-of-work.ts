import type { PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { runSerializableWrite } from '../shared/serializable-write.js';
import { PrismaJournalRepository } from '../journal-repository/journal.repository.js';
import { PrismaJournalLineRepository } from '../journal-line-repository/journal-line.repository.js';
import { PrismaLoanRepository } from '../loan-repository/loan.repository.js';
import { PrismaLoanScheduleRepository } from '../loan-schedule-repository/loan-schedule.repository.js';
import type { LoanUnitOfWork, LoanWriteContext } from './types.js';

export class PrismaLoanUnitOfWork implements LoanUnitOfWork {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async runSerializable<T>(fn: (ctx: LoanWriteContext) => Promise<T>): Promise<T> {
    return runSerializableWrite(
      this.db,
      (tx) => ({
        journalRepository: new PrismaJournalRepository(tx),
        journalLineRepository: new PrismaJournalLineRepository(tx),
        loanRepository: new PrismaLoanRepository(tx),
        loanScheduleRepository: new PrismaLoanScheduleRepository(tx),
      }),
      fn,
    );
  }
}

export const loanUnitOfWork = new PrismaLoanUnitOfWork();
