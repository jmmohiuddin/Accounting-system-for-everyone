import type { PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { JournalEntryWithLines } from '../journal-posting/types.js';
import type { ReferenceNumberService } from './types.js';

/**
 * Thin lookup only — see types.ts for why. Never generates a reference
 * number; that is exclusively DB Trigger 6's job.
 */
export class ReferenceNumberServiceImpl implements ReferenceNumberService {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async findByReferenceNumber(referenceNumber: string): Promise<JournalEntryWithLines | null> {
    return this.db.journalEntry.findUnique({
      where: { referenceNumber },
      include: { lines: true },
    });
  }
}

export const referenceNumberService = new ReferenceNumberServiceImpl();
