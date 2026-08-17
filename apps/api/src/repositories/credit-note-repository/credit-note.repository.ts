import type { CreditNote } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { CreateCreditNoteData, CreditNoteRepository } from './types.js';

export class PrismaCreditNoteRepository implements CreditNoteRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateCreditNoteData): Promise<CreditNote> {
    return this.db.creditNote.create({ data });
  }

  async findByInvoice(invoiceId: string): Promise<CreditNote[]> {
    return this.db.creditNote.findMany({ where: { invoiceId }, orderBy: { noteDate: 'asc' } });
  }

  async findById(id: string): Promise<CreditNote | null> {
    return this.db.creditNote.findUnique({ where: { id } });
  }
}

export const creditNoteRepository = new PrismaCreditNoteRepository();
