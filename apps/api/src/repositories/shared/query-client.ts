import type { Prisma, PrismaClient } from '@prisma/client';

/** Every Prisma-backed repository accepts either the top-level client or an
 * open transaction client -- the same shape services accepted directly
 * before this repository layer existed. Lets a repository be constructed
 * fresh, scoped to one transaction, without changing its own code. */
export type QueryClient = PrismaClient | Prisma.TransactionClient;
