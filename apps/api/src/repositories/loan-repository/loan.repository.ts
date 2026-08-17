import type { Loan } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { CreateLoanData, LoanListFilter, LoanRepository } from './types.js';

export class PrismaLoanRepository implements LoanRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateLoanData): Promise<Loan> {
    return this.db.loan.create({
      data: {
        id: data.id,
        lenderName: data.lenderName,
        principal: data.principal,
        interestRate: data.interestRate,
        startDate: data.startDate,
        termMonths: data.termMonths,
        notesPayableAccountId: data.notesPayableAccountId,
        interestExpenseAccountId: data.interestExpenseAccountId,
        interestPayableAccountId: data.interestPayableAccountId,
        drawdownJournalEntryId: data.drawdownJournalEntryId,
        createdByFounderId: data.createdByFounderId,
      },
    });
  }

  async findMany(filter: LoanListFilter = {}): Promise<Loan[]> {
    return this.db.loan.findMany({
      where: filter.includeArchived ? {} : { archivedAt: null },
      orderBy: { startDate: 'desc' },
    });
  }

  async findById(id: string): Promise<Loan | null> {
    return this.db.loan.findUnique({ where: { id } });
  }

  async archive(id: string): Promise<void> {
    await this.db.loan.update({ where: { id }, data: { archivedAt: new Date() } });
  }
}

export const loanRepository = new PrismaLoanRepository();
