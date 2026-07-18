import type { FounderProfileDto } from './founder.js';
import type { MoneySnapshotDto, RunwayDto } from './financial-calculation.js';

/** Matches apps/api/src/routes/dashboard.ts's response shape exactly — a
 * pure composition of three existing reads, no new figure computed. */
export interface DashboardDto {
  moneySnapshot: MoneySnapshotDto;
  founderEquity: FounderProfileDto[];
  runway: RunwayDto;
}
