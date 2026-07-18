import type { IsoDateString } from '../common.js';
import type { FounderSummaryDto } from './founder.js';

/** Mirrors the response shape apps/api/src/routes/auth.ts's zod
 * `TokensResponse` schema already validates against — login and refresh
 * both return this exact shape. Defined once here so the frontend SDK
 * types against the real contract instead of a hand-guessed duplicate. */
export interface AuthTokensDto {
  tokenType: 'Bearer';
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  refreshTokenExpiresAt: IsoDateString;
  founder: FounderSummaryDto;
}
