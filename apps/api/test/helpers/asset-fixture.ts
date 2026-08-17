import { Prisma } from '@prisma/client';
import type { Asset, AssetCategory, DepreciationSchedule } from '@prisma/client';
import type {
  AssetCategoryListFilter,
  AssetCategoryRepository,
  CreateAssetCategoryData,
  UpdateAssetCategoryData,
} from '../../src/repositories/asset-category-repository/types.js';
import type {
  AssetListFilter,
  AssetRepository,
  CreateAssetData,
  DisposeAssetData,
  ReviseDepreciationTermsData,
  UpdateAssetData,
} from '../../src/repositories/asset-repository/types.js';
import type {
  CreateDepreciationScheduleData,
  DepreciationScheduleRepository,
  DuePeriodFilter,
  MarkPostedData,
} from '../../src/repositories/depreciation-schedule-repository/types.js';

/**
 * In-memory doubles for the asset aggregate, shared by the asset-register
 * and depreciation suites.
 *
 * ── Why they are shared rather than hand-rolled per suite ──────────────
 *
 * `AssetRegisterService` and `DepreciationService` write to the SAME three
 * tables through the same unit of work — acquisition writes the asset and
 * its whole schedule, posting reads the schedule and writes back to both.
 * Two independent fakes would diverge, and the pair of suites would then be
 * proving things about two different systems. In particular `markPosted`'s
 * CONDITIONAL behaviour (TR-JOB-01) is the whole point of the depreciation
 * suite and has to be faithful in both.
 *
 * Deliberately its own file rather than an addition to
 * `balanced-posting.ts`: that helper is about entry SHAPE and is imported
 * by suites this change does not own.
 */

export function d(value: string | number): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

/** A category row, with the defaults FR-112 makes editable. */
export function makeAssetCategory(
  overrides: Partial<AssetCategory> & Pick<AssetCategory, 'id' | 'name'>,
): AssetCategory {
  return {
    assetClass: 'TANGIBLE',
    defaultUsefulLifeMonths: 60,
    defaultDepreciationMethod: 'STRAIGHT_LINE',
    archivedAt: null,
    createdAt: new Date(),
    ...overrides,
  };
}

export class FakeAssetCategoryRepo implements AssetCategoryRepository {
  readonly rows = new Map<string, AssetCategory>();

  constructor(seed: AssetCategory[] = []) {
    for (const row of seed) this.rows.set(row.id, row);
  }

  async create(data: CreateAssetCategoryData): Promise<AssetCategory> {
    const row = makeAssetCategory(data);
    this.rows.set(row.id, row);
    return row;
  }

  async findMany(filter: AssetCategoryListFilter = {}): Promise<AssetCategory[]> {
    return [...this.rows.values()].filter(
      (row) =>
        (filter.includeArchived || !row.archivedAt) &&
        (!filter.assetClass || row.assetClass === filter.assetClass),
    );
  }

  async findById(id: string): Promise<AssetCategory | null> {
    return this.rows.get(id) ?? null;
  }

  async findByName(name: string): Promise<AssetCategory | null> {
    return [...this.rows.values()].find((row) => row.name === name) ?? null;
  }

  async update(id: string, data: UpdateAssetCategoryData): Promise<AssetCategory> {
    const row = { ...this.rows.get(id)!, ...data };
    this.rows.set(id, row);
    return row;
  }

  async archive(id: string): Promise<void> {
    this.rows.set(id, { ...this.rows.get(id)!, archivedAt: new Date() });
  }
}

export class FakeAssetRepo implements AssetRepository {
  readonly rows = new Map<string, Asset>();
  /** Every prefix `nextAssetNumber` was asked for, in order — so a suite
   * can assert that an intangible got IA and a fixed asset got FA. */
  readonly numberPrefixes: string[] = [];

  async create(data: CreateAssetData): Promise<Asset> {
    const row: Asset = {
      id: data.id,
      assetNumber: data.assetNumber,
      name: data.name,
      description: data.description ?? null,
      assetClass: data.assetClass,
      categoryId: data.categoryId,
      status: 'ACTIVE',
      inUse: true,
      purchaseDate: data.purchaseDate,
      inServiceDate: data.inServiceDate,
      cost: d(String(data.cost)),
      salvageValue: d(String(data.salvageValue)),
      usefulLifeMonths: data.usefulLifeMonths,
      legalLifeMonths: data.legalLifeMonths ?? null,
      depreciationMethod: data.depreciationMethod,
      totalExpectedUnits:
        data.totalExpectedUnits == null ? null : d(String(data.totalExpectedUnits)),
      assetAccountId: data.assetAccountId,
      accumulatedAccountId: data.accumulatedAccountId,
      expenseAccountId: data.expenseAccountId,
      notes: data.notes ?? null,
      acquisitionJournalEntryId: data.acquisitionJournalEntryId,
      createdByFounderId: data.createdByFounderId,
      disposalJournalEntryId: null,
      disposalProceeds: null,
      disposalDate: null,
      disposedAt: null,
      disposedByFounderId: null,
      archivedAt: null,
      createdAt: new Date(),
    };
    this.rows.set(row.id, row);
    return row;
  }

  async findMany(filter: AssetListFilter = {}): Promise<Asset[]> {
    return [...this.rows.values()].filter(
      (a) =>
        (filter.includeArchived || !a.archivedAt) &&
        (!filter.categoryId || a.categoryId === filter.categoryId) &&
        (!filter.assetClass || a.assetClass === filter.assetClass) &&
        (!filter.status || a.status === filter.status),
    );
  }

  async findById(id: string): Promise<Asset | null> {
    return this.rows.get(id) ?? null;
  }

  async update(id: string, data: UpdateAssetData): Promise<Asset> {
    const row = { ...this.rows.get(id)!, ...data };
    this.rows.set(id, row);
    return row;
  }

  async reviseDepreciationTerms(id: string, data: ReviseDepreciationTermsData): Promise<Asset> {
    const row: Asset = {
      ...this.rows.get(id)!,
      salvageValue: d(String(data.salvageValue)),
      usefulLifeMonths: data.usefulLifeMonths,
      legalLifeMonths: data.legalLifeMonths ?? null,
      depreciationMethod: data.depreciationMethod,
      totalExpectedUnits:
        data.totalExpectedUnits == null ? null : d(String(data.totalExpectedUnits)),
    };
    this.rows.set(id, row);
    return row;
  }

  async archive(id: string): Promise<void> {
    this.rows.set(id, { ...this.rows.get(id)!, archivedAt: new Date() });
  }

  async markDisposed(id: string, data: DisposeAssetData): Promise<Asset> {
    const row: Asset = {
      ...this.rows.get(id)!,
      disposalJournalEntryId: data.disposalJournalEntryId,
      disposalProceeds: d(String(data.disposalProceeds)),
      disposalDate: data.disposalDate,
      disposedAt: data.disposedAt,
      disposedByFounderId: data.disposedByFounderId,
      status: 'DISPOSED',
    };
    this.rows.set(id, row);
    return row;
  }

  /** Conditional on the asset still being ACTIVE, exactly as the real one
   * is — a disposal that lands mid-flight must not be dragged back. */
  async markFullyDepreciated(id: string): Promise<boolean> {
    const row = this.rows.get(id);
    if (!row || row.status !== 'ACTIVE') return false;
    this.rows.set(id, { ...row, status: 'FULLY_DEPRECIATED' });
    return true;
  }

  async nextAssetNumber(prefix: string): Promise<string> {
    this.numberPrefixes.push(prefix);
    const used = [...this.rows.values()].filter((a) =>
      a.assetNumber.startsWith(`${prefix}-`),
    ).length;
    return `${prefix}-${String(used + 1).padStart(4, '0')}`;
  }
}

export class FakeDepreciationScheduleRepo implements DepreciationScheduleRepository {
  readonly rows = new Map<string, DepreciationSchedule>();

  async createMany(rows: CreateDepreciationScheduleData[]): Promise<void> {
    for (const data of rows) {
      this.rows.set(data.id, {
        id: data.id,
        assetId: data.assetId,
        periodNumber: data.periodNumber,
        periodStart: data.periodStart,
        periodEnd: data.periodEnd,
        openingBookValue: d(String(data.openingBookValue)),
        depreciationAmount: d(String(data.depreciationAmount)),
        accumulatedDepreciation: d(String(data.accumulatedDepreciation)),
        closingBookValue: d(String(data.closingBookValue)),
        unitsThisPeriod: data.unitsThisPeriod == null ? null : d(String(data.unitsThisPeriod)),
        governingLife: data.governingLife,
        status: 'SCHEDULED',
        journalEntryId: null,
        postedAt: null,
        createdAt: new Date(),
      });
    }
  }

  async findByAssetId(assetId: string): Promise<DepreciationSchedule[]> {
    return [...this.rows.values()]
      .filter((row) => row.assetId === assetId)
      .sort((a, b) => a.periodNumber - b.periodNumber);
  }

  async findById(id: string): Promise<DepreciationSchedule | null> {
    return this.rows.get(id) ?? null;
  }

  async findDuePeriods(filter: DuePeriodFilter): Promise<DepreciationSchedule[]> {
    const due = [...this.rows.values()]
      .filter(
        (row) =>
          row.status === 'SCHEDULED' &&
          row.journalEntryId === null &&
          row.periodEnd <= filter.onOrBefore &&
          (!filter.assetId || row.assetId === filter.assetId),
      )
      .sort(
        (a, b) =>
          a.periodEnd.getTime() - b.periodEnd.getTime() ||
          a.periodNumber - b.periodNumber ||
          a.assetId.localeCompare(b.assetId),
      );
    return filter.limit === undefined ? due : due.slice(0, filter.limit);
  }

  async countDuePeriods(filter: Omit<DuePeriodFilter, 'limit'>): Promise<number> {
    return (await this.findDuePeriods(filter)).length;
  }

  /** THE conditional write behind TR-JOB-01. A second caller for the same
   * row gets `false`, and the service is required to roll its entry back
   * out on that answer. */
  async markPosted(id: string, data: MarkPostedData): Promise<boolean> {
    const row = this.rows.get(id);
    if (!row || row.status !== 'SCHEDULED' || row.journalEntryId !== null) return false;
    this.rows.set(id, {
      ...row,
      status: 'POSTED',
      journalEntryId: data.journalEntryId,
      postedAt: data.postedAt,
    });
    return true;
  }

  async markSkipped(id: string): Promise<boolean> {
    const row = this.rows.get(id);
    if (!row || row.status !== 'SCHEDULED' || row.journalEntryId !== null) return false;
    this.rows.set(id, { ...row, status: 'SKIPPED' });
    return true;
  }

  async deleteUnpostedFrom(assetId: string, fromPeriodNumber: number): Promise<number> {
    let removed = 0;
    for (const [id, row] of this.rows) {
      if (
        row.assetId === assetId &&
        row.periodNumber >= fromPeriodNumber &&
        row.status !== 'POSTED' &&
        row.journalEntryId === null
      ) {
        this.rows.delete(id);
        removed += 1;
      }
    }
    return removed;
  }

  async highestPostedPeriodNumber(assetId: string): Promise<number> {
    return [...this.rows.values()]
      .filter((row) => row.assetId === assetId && row.status === 'POSTED')
      .reduce((highest, row) => Math.max(highest, row.periodNumber), 0);
  }
}
