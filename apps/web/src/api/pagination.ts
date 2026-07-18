import type { PaginatedResponseDto, PaginationParamsDto } from '@nfos/shared';

export type { PaginatedResponseDto, PaginationParamsDto };

/** Every list endpoint takes the same two cursor-pagination params — one
 * shared alias keeps every domain module's `list()` signature identical
 * instead of each hand-rolling `{ limit?, cursor? }`. */
export type CursorPaginationParams = PaginationParamsDto;
