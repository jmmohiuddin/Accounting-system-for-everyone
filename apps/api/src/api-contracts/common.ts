import { Prisma } from '@prisma/client';

/**
 * Shared response/request contracts for the API layer (Phase 4). Written
 * now, ahead of the API itself, so Phase 4 is mostly wiring these
 * contracts into Fastify routes rather than inventing shapes under time
 * pressure. Every contract here is deliberately plain data (no class
 * instances, no Prisma types) — the one boundary where internal domain
 * shapes (Prisma.Decimal, Date objects) become JSON-safe, framework-
 * agnostic values that a web or future Android client can consume
 * identically (Development Specification §2.3).
 */

/**
 * Matches the shape already established in
 * apps/api/src/plugins/error-handler.ts (the single, consistent JSON error
 * contract every response uses) — defined here so it's a shared, testable
 * contract rather than a private inline interface duplicated wherever an
 * error response needs describing.
 */
export interface ErrorResponseDto {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId: string;
  };
}

export type SortOrder = 'asc' | 'desc';

export interface PaginationParamsDto {
  limit?: number;
  cursor?: string;
}

export interface PaginatedResponseDto<T> {
  items: T[];
  nextCursor: string | null;
}

/**
 * Every monetary value crossing the API boundary is a fixed 2-decimal-place
 * string, never a native JSON number (Architecture §31: exact NUMERIC,
 * never float — that guarantee is worthless if the API re-introduces
 * float risk by serializing money as `number`). `Prisma.Decimal` already
 * has a `toJSON()` that stringifies via `.toString()`, which is NOT
 * guaranteed to be 2-decimal-padded (e.g. a whole-number balance
 * serializes as `"100000"`, not `"100000.00"`) — this is the one
 * canonical function that fixes that, so every DTO mapper uses it instead
 * of relying on default serialization.
 */
export function toMoneyString(value: Prisma.Decimal | null | undefined): string {
  return (value ?? new Prisma.Decimal(0)).toFixed(2);
}

/** ISO 8601 — Date's own default JSON serialization already does this, but
 * an explicit function keeps every DTO mapper's intent visible and gives
 * every mapper one place to change if the wire format ever needs to. */
export function toIsoString(value: Date): string {
  return value.toISOString();
}
