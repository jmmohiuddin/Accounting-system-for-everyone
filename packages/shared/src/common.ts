/**
 * Wire-format primitives shared by every DTO. Every monetary value
 * crossing the API boundary is a fixed 2-decimal-place string, never a
 * native JSON number (Architecture §31); every timestamp is an ISO 8601
 * string. These type aliases exist so a DTO field's intent is visible at
 * the type level, not just in a comment.
 */
export type MoneyString = string;
export type IsoDateString = string;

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
