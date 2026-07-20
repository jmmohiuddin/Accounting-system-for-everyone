import { Prisma, type PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { PrismaAuditEventRepository } from '../audit-event-repository/audit-event.repository.js';
import type { AuditChainUnitOfWork, AuditChainWriteContext } from './types.js';

export class PrismaAuditChainUnitOfWork implements AuditChainUnitOfWork {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async runSerializable<T>(fn: (ctx: AuditChainWriteContext) => Promise<T>): Promise<T> {
    return this.db.$transaction(
      async (tx) => fn({ auditEventRepository: new PrismaAuditEventRepository(tx) }),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}

export const auditChainUnitOfWork = new PrismaAuditChainUnitOfWork();
