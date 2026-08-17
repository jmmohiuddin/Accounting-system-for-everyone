import type { PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { runSerializableWrite } from '../shared/serializable-write.js';
import { PrismaJournalRepository } from '../journal-repository/journal.repository.js';
import { PrismaJournalLineRepository } from '../journal-line-repository/journal-line.repository.js';
import { PrismaAssetRepository } from '../asset-repository/asset.repository.js';
import { PrismaDepreciationScheduleRepository } from '../depreciation-schedule-repository/depreciation-schedule.repository.js';
import type { AssetUnitOfWork, AssetWriteContext } from './types.js';

export class PrismaAssetUnitOfWork implements AssetUnitOfWork {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async runSerializable<T>(fn: (ctx: AssetWriteContext) => Promise<T>): Promise<T> {
    return runSerializableWrite(
      this.db,
      (tx) => ({
        journalRepository: new PrismaJournalRepository(tx),
        journalLineRepository: new PrismaJournalLineRepository(tx),
        assetRepository: new PrismaAssetRepository(tx),
        depreciationScheduleRepository: new PrismaDepreciationScheduleRepository(tx),
      }),
      fn,
    );
  }
}

export const assetUnitOfWork = new PrismaAssetUnitOfWork();
