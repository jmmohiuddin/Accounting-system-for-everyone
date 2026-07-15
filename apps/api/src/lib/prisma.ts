import { PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';

/**
 * Single shared Prisma Client instance for the whole process.
 *
 * Reminder for Phase 1 (Architecture §2.2 of the Development Specification):
 * Prisma's schema file cannot author database triggers. The Equity Change
 * Rule, the Two-Check Rule, and atomic-reversal triggers must be added as
 * raw SQL inside a Prisma migration, not simulated only in service code.
 */
export const prisma = new PrismaClient({
  log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
});

export async function disconnectPrisma(): Promise<void> {
  await prisma.$disconnect();
}
