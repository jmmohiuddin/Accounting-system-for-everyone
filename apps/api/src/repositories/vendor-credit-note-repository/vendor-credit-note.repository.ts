import type { VendorCreditNote } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { CreateVendorCreditNoteData, VendorCreditNoteRepository } from './types.js';

export class PrismaVendorCreditNoteRepository implements VendorCreditNoteRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateVendorCreditNoteData): Promise<VendorCreditNote> {
    return this.db.vendorCreditNote.create({ data });
  }

  async findByBill(billId: string): Promise<VendorCreditNote[]> {
    return this.db.vendorCreditNote.findMany({ where: { billId }, orderBy: { noteDate: 'asc' } });
  }

  async findById(id: string): Promise<VendorCreditNote | null> {
    return this.db.vendorCreditNote.findUnique({ where: { id } });
  }
}

export const vendorCreditNoteRepository = new PrismaVendorCreditNoteRepository();
