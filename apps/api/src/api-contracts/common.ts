import { Prisma } from '@prisma/client';
import type {
  ErrorResponseDto,
  PaginatedResponseDto,
  PaginationParamsDto,
  SortOrder,
} from '@nfos/shared';

/**
 * Response/request contracts for the API layer. The wire-format TYPES
 * (`ErrorResponseDto`, pagination shapes, `SortOrder`) live in
 * `@nfos/shared` — the single definition apps/web's SDK also imports
 * directly — and are re-exported here unchanged so every existing import
 * of `from '../api-contracts/common.js'` in this codebase keeps working.
 * What stays local to apps/api: the mapper functions below, which convert
 * internal domain shapes (`Prisma.Decimal`, `Date`) into the JSON-safe
 * wire format `@nfos/shared`'s types describe — that conversion is
 * backend-only logic, never something the frontend needs to duplicate.
 */
export type { ErrorResponseDto, PaginatedResponseDto, PaginationParamsDto, SortOrder };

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
