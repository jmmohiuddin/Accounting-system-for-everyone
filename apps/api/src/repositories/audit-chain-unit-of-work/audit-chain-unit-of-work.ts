import type { PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { runSerializableWrite } from '../shared/serializable-write.js';
import { PrismaAuditEventRepository } from '../audit-event-repository/audit-event.repository.js';
import type { AuditChainUnitOfWork, AuditChainWriteContext } from './types.js';

export class PrismaAuditChainUnitOfWork implements AuditChainUnitOfWork {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async runSerializable<T>(fn: (ctx: AuditChainWriteContext) => Promise<T>): Promise<T> {
    return runSerializableWrite(
      this.db,
      (tx) => ({ auditEventRepository: new PrismaAuditEventRepository(tx) }),
      fn,
    );
  }
}

export const auditChainUnitOfWork = new PrismaAuditChainUnitOfWork();
