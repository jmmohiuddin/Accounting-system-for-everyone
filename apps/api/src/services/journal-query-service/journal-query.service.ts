import { NotFoundError } from '../../errors/AppError.js';
import { journalRepository } from '../../repositories/journal-repository/journal.repository.js';
import type { JournalRepository } from '../../repositories/journal-repository/types.js';
import type { JournalEntryWithLines } from '../journal-posting/types.js';
import type {
  JournalQueryFilters,
  JournalQueryPage,
  JournalQueryService,
  PaginationOptions,
} from './types.js';

export class JournalQueryServiceImpl implements JournalQueryService {
  constructor(private readonly journal: JournalRepository = journalRepository) {}

  async getById(id: string): Promise<JournalEntryWithLines> {
    const entry = await this.journal.findById(id);
    if (!entry) {
      throw new NotFoundError(
        `We could not find that record (${id}). It may have been removed since this screen ` +
          'loaded — refresh and try again.',
      );
    }
    return entry;
  }

  async getByReferenceNumber(referenceNumber: string): Promise<JournalEntryWithLines> {
    const entry = await this.journal.findByReferenceNumber(referenceNumber);
    if (!entry) {
      throw new NotFoundError(
        `Nothing was recorded under reference ${referenceNumber}. Check the reference and ` +
          'try again.',
      );
    }
    return entry;
  }

  async list(
    filters: JournalQueryFilters = {},
    pagination: PaginationOptions = {},
  ): Promise<JournalQueryPage> {
    return this.journal.findMany(filters, pagination);
  }
}

export const journalQueryService = new JournalQueryServiceImpl();
