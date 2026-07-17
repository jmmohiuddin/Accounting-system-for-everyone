import { journalRepository } from '../../repositories/journal-repository/journal.repository.js';
import type { JournalRepository } from '../../repositories/journal-repository/types.js';
import type { JournalEntryWithLines } from '../journal-posting/types.js';
import type { ReferenceNumberService } from './types.js';

/**
 * Thin lookup only — see types.ts for why. Never generates a reference
 * number; that is exclusively DB Trigger 6's job. Reuses JournalRepository
 * rather than owning a duplicate "find entry by reference number" query.
 */
export class ReferenceNumberServiceImpl implements ReferenceNumberService {
  constructor(private readonly journal: JournalRepository = journalRepository) {}

  async findByReferenceNumber(referenceNumber: string): Promise<JournalEntryWithLines | null> {
    return this.journal.findByReferenceNumber(referenceNumber);
  }
}

export const referenceNumberService = new ReferenceNumberServiceImpl();
