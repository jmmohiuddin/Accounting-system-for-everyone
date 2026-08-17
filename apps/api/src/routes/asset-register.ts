import { AssetClass, AssetStatus, DepreciationMethod } from '@prisma/client';
import type { AssetCategory } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { NotFoundError } from '../errors/AppError.js';
import {
  toAssetCategoryDto,
  toAssetDto,
  toAssetScheduleDto,
  toAssetScheduleReportDto,
  toDepreciationScheduleRowDto,
  toDisposalPreviewDto,
  toPostDepreciationResultDto,
} from '../api-contracts/asset-register.js';
import { assetRegisterService } from '../services/asset-register-service/asset-register.service.js';
import { depreciationService } from '../services/depreciation-service/depreciation.service.js';
import { assetCategoryRepository } from '../repositories/asset-category-repository/asset-category.repository.js';
import { depreciationScheduleRepository } from '../repositories/depreciation-schedule-repository/depreciation-schedule.repository.js';
import {
  AssetCategoryDtoSchema,
  AssetDtoSchema,
  AssetScheduleDtoSchema,
  AssetScheduleReportDtoSchema,
  DepreciationScheduleRowDtoSchema,
  DisposalPreviewDtoSchema,
  PostDepreciationResultDtoSchema,
  UuidString,
} from './shared-schemas.js';

/**
 * Company Asset Register endpoints (Architecture §13, founder decisions
 * 2026-07-27), the depreciation engine (M12, FR-112…FR-116) and the
 * intangible register (M13, FR-120…FR-123). Controller responsibilities
 * only — every RULE (the atomic acquire-plus-journal-plus-schedule write,
 * the atomic dispose-plus-journal write, the once-only disposal guard,
 * which combinations of terms are coherent, how a period posts exactly
 * once) lives in AssetRegisterService and DepreciationService.
 */

const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const DecimalString = z.string().regex(/^\d+(\.\d{1,2})?$/, 'Expected a positive decimal amount');
const NonNegativeDecimalString = z
  .string()
  .regex(/^\d+(\.\d{1,2})?$/, 'Expected a non-negative decimal amount');
/** Units are a COUNT, not money, so four decimal places rather than two. */
const UnitsString = z
  .string()
  .regex(/^\d+(\.\d{1,4})?$/, 'Expected a unit count with up to 4 decimal places');
/** A hundred years, in months. An upper bound because a typo of 6000 in a
 * useful-life field would generate six thousand schedule rows in one
 * transaction, which is a denial of service dressed as a data entry
 * mistake. */
const LifeMonths = z.number().int().min(1).max(1200);

function toUtcDate(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

/**
 * Every asset response carries its category NAME, and the mapper REQUIRES
 * the category rather than accepting an optional one (see there). For a
 * LIST that would be one lookup per row, so the categories are fetched
 * once and indexed — the whole table is ten rows on a fresh install and a
 * few dozen at worst, which is smaller than a single page of assets.
 */
async function categoryIndex(): Promise<Map<string, AssetCategory>> {
  const categories = await assetCategoryRepository.findMany({ includeArchived: true });
  return new Map(categories.map((c) => [c.id, c]));
}

async function requireCategory(categoryId: string): Promise<AssetCategory> {
  const category = await assetCategoryRepository.findById(categoryId);
  if (!category) {
    // Unreachable while the foreign key holds. Thrown rather than
    // non-null-asserted so that if it ever IS reachable, the response says
    // what happened instead of surfacing as a TypeError in a serializer.
    throw new NotFoundError(`Asset category ${categoryId} does not exist`);
  }
  return category;
}

const CreateAssetBody = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  categoryId: UuidString,
  purchaseDate: DateOnly.optional(),
  inServiceDate: DateOnly.optional(),
  cost: DecimalString,
  salvageValue: NonNegativeDecimalString.optional(),
  usefulLifeMonths: LifeMonths.optional(),
  legalLifeMonths: LifeMonths.optional(),
  depreciationMethod: z.nativeEnum(DepreciationMethod).optional(),
  totalExpectedUnits: UnitsString.optional(),
  moneyAccountId: UuidString,
  notes: z.string().optional(),
});

const UpdateAssetBody = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  categoryId: UuidString.optional(),
  notes: z.string().optional(),
  inUse: z.boolean().optional(),
});

const ReviseTermsBody = z.object({
  salvageValue: NonNegativeDecimalString,
  usefulLifeMonths: LifeMonths,
  legalLifeMonths: LifeMonths.nullable().optional(),
  depreciationMethod: z.nativeEnum(DepreciationMethod),
  totalExpectedUnits: UnitsString.nullable().optional(),
});

const DisposeAssetBody = z.object({
  disposalProceeds: NonNegativeDecimalString,
  moneyAccountId: UuidString.optional(),
  entryDate: DateOnly.optional(),
});

export default async function assetRegisterRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  // ── FR-112: categories and their editable defaults ──────────────────

  r.get(
    '/asset-categories',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['asset-register'],
        summary: 'List asset categories and their default useful lives (FR-112)',
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          includeArchived: z.coerce.boolean().optional(),
          assetClass: z.nativeEnum(AssetClass).optional(),
        }),
        response: { 200: z.array(AssetCategoryDtoSchema) },
      },
    },
    async (request) => {
      const categories = await assetRegisterService.listCategories(request.query);
      return categories.map(toAssetCategoryDto);
    },
  );

  r.post(
    '/asset-categories',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['asset-register'],
        summary: 'Create an asset category (FR-112)',
        security: [{ bearerAuth: [] }],
        body: z.object({
          name: z.string().min(1),
          assetClass: z.nativeEnum(AssetClass),
          defaultUsefulLifeMonths: LifeMonths,
          defaultDepreciationMethod: z.nativeEnum(DepreciationMethod).optional(),
        }),
        response: { 201: AssetCategoryDtoSchema },
      },
    },
    async (request, reply) => {
      const category = await assetRegisterService.createCategory(request.body);
      return reply.status(201).send(toAssetCategoryDto(category));
    },
  );

  r.patch(
    '/asset-categories/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['asset-register'],
        summary:
          "Edit a category's default useful life or method (FR-112). Never its name, and never an asset already classified under it — a default that reached backwards would restate schedules that have already posted",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        body: z.object({
          defaultUsefulLifeMonths: LifeMonths.optional(),
          defaultDepreciationMethod: z.nativeEnum(DepreciationMethod).optional(),
        }),
        response: { 200: AssetCategoryDtoSchema },
      },
    },
    async (request) => {
      const category = await assetRegisterService.updateCategory(request.params.id, request.body);
      return toAssetCategoryDto(category);
    },
  );

  r.post(
    '/asset-categories/:id/archive',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['asset-register'],
        summary: 'Archive an asset category (DL-01 soft-delete)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 204: z.void() },
      },
    },
    async (request, reply) => {
      await assetRegisterService.archiveCategory(request.params.id);
      return reply.status(204).send();
    },
  );

  // ── The register ────────────────────────────────────────────────────

  r.post(
    '/assets',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['asset-register'],
        summary:
          'Acquire an Asset — atomically posts its ASSET_CONVERSION journal entry AND writes its whole depreciation schedule (AS-01/AS-02, FR-113)',
        security: [{ bearerAuth: [] }],
        body: CreateAssetBody,
        response: { 201: AssetDtoSchema },
      },
    },
    async (request, reply) => {
      const asset = await assetRegisterService.acquireAsset({
        name: request.body.name,
        description: request.body.description,
        categoryId: request.body.categoryId,
        purchaseDate: request.body.purchaseDate ? toUtcDate(request.body.purchaseDate) : undefined,
        inServiceDate: request.body.inServiceDate
          ? toUtcDate(request.body.inServiceDate)
          : undefined,
        cost: request.body.cost,
        salvageValue: request.body.salvageValue,
        usefulLifeMonths: request.body.usefulLifeMonths,
        legalLifeMonths: request.body.legalLifeMonths,
        depreciationMethod: request.body.depreciationMethod,
        totalExpectedUnits: request.body.totalExpectedUnits,
        moneyAccountId: request.body.moneyAccountId,
        notes: request.body.notes,
        createdByFounderId: request.user.founderId,
      });
      return reply.status(201).send(toAssetDto(asset, await requireCategory(asset.categoryId)));
    },
  );

  r.get(
    '/assets',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['asset-register'],
        summary:
          'List assets — searchable by tag (Architecture §13.5), category, class and status. `assetClass=INTANGIBLE` is the intangible register (FR-120)',
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          includeArchived: z.coerce.boolean().optional(),
          categoryId: UuidString.optional(),
          assetClass: z.nativeEnum(AssetClass).optional(),
          status: z.nativeEnum(AssetStatus).optional(),
          tagId: UuidString.optional(),
        }),
        response: { 200: z.array(AssetDtoSchema) },
      },
    },
    async (request) => {
      const [assets, categories] = await Promise.all([
        assetRegisterService.listAssets(request.query),
        categoryIndex(),
      ]);
      return assets.map((asset) => toAssetDto(asset, categories.get(asset.categoryId)!));
    },
  );

  r.get(
    '/assets/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['asset-register'],
        summary: 'Get one Asset',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: AssetDtoSchema },
      },
    },
    async (request) => {
      const asset = await assetRegisterService.getAsset(request.params.id);
      return toAssetDto(asset, await requireCategory(asset.categoryId));
    },
  );

  r.patch(
    '/assets/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['asset-register'],
        summary:
          "Update an Asset's name, description, category, notes or in-use flag. Its accounting STATUS is never set by hand, and its depreciation TERMS go through PATCH /assets/:id/depreciation, which rebuilds the schedule with them",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        body: UpdateAssetBody,
        response: { 200: AssetDtoSchema },
      },
    },
    async (request) => {
      const asset = await assetRegisterService.updateAsset(request.params.id, request.body);
      return toAssetDto(asset, await requireCategory(asset.categoryId));
    },
  );

  r.post(
    '/assets/:id/archive',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['asset-register'],
        summary: 'Archive an Asset (DL-01 soft-delete)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 204: z.void() },
      },
    },
    async (request, reply) => {
      await assetRegisterService.archiveAsset(request.params.id);
      return reply.status(204).send();
    },
  );

  // ── FR-113 / FR-114: the schedule, and posting it ───────────────────

  r.get(
    '/assets/:id/depreciation',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['asset-register'],
        summary:
          'The complete depreciation or amortization schedule for one asset, viewable IN FULL before anything posts (FR-113), with the sentence stating which life governs and why (FR-121)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: AssetScheduleDtoSchema },
      },
    },
    async (request) => {
      const result = await depreciationService.getSchedule(request.params.id);
      return toAssetScheduleDto(result, await requireCategory(result.asset.categoryId));
    },
  );

  r.patch(
    '/assets/:id/depreciation',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['asset-register'],
        summary:
          "Revise an asset's depreciation terms and rebuild its schedule — POSTED periods are preserved and only future ones are recalculated (TRD §4.10)",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        body: ReviseTermsBody,
        response: { 200: AssetScheduleDtoSchema },
      },
    },
    async (request) => {
      const result = await depreciationService.reviseTerms({
        assetId: request.params.id,
        salvageValue: request.body.salvageValue,
        usefulLifeMonths: request.body.usefulLifeMonths,
        legalLifeMonths: request.body.legalLifeMonths ?? null,
        depreciationMethod: request.body.depreciationMethod,
        totalExpectedUnits: request.body.totalExpectedUnits ?? null,
        revisedByFounderId: request.user.founderId,
      });
      return toAssetScheduleDto(result, await requireCategory(result.asset.categoryId));
    },
  );

  r.post(
    '/depreciation/post',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['asset-register'],
        summary:
          'Post every depreciation period that has ended and not yet posted (FR-114). Idempotent: running it twice posts once, because a row that has posted is no longer a candidate (TR-JOB-01)',
        security: [{ bearerAuth: [] }],
        body: z.object({
          onOrBefore: DateOnly.optional(),
          assetId: UuidString.optional(),
          limit: z.number().int().min(1).max(500).optional(),
        }),
        response: { 200: PostDepreciationResultDtoSchema },
      },
    },
    async (request) => {
      const result = await depreciationService.postDuePeriods({
        onOrBefore: request.body.onOrBefore ? toUtcDate(request.body.onOrBefore) : new Date(),
        assetId: request.body.assetId,
        limit: request.body.limit,
      });
      return toPostDepreciationResultDto(result);
    },
  );

  r.post(
    '/depreciation/schedule-rows/:id/post',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['asset-register'],
        summary:
          "FR-114's review-before-post: post ONE named period. A row that has already posted comes back with `posted: false` and its unchanged state — a no-op, not an error, for the same reason a second run of the job is",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: {
          200: z.object({
            posted: z.boolean(),
            row: DepreciationScheduleRowDtoSchema,
          }),
        },
      },
    },
    async (request) => {
      await depreciationService.postOnePeriod(request.params.id);
      // Read the row BACK rather than mapping the service's return value:
      // what the caller renders is the row's real state, and reading it
      // proves the write landed instead of reporting what was intended.
      const row = await depreciationScheduleRepository.findById(request.params.id);
      if (!row)
        throw new NotFoundError(`Depreciation schedule row ${request.params.id} does not exist`);
      return { posted: row.status === 'POSTED', row: toDepreciationScheduleRowDto(row) };
    },
  );

  // ── FR-115 / TR-DEP-03: preview, then dispose ───────────────────────

  r.get(
    '/assets/:id/disposal-preview',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['asset-register'],
        summary:
          'What disposing this asset for a given amount would post, and WHY the gain or loss is what it is (FR-115) — computed by the same function that posts it, so the two cannot disagree',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        querystring: z.object({ proceeds: NonNegativeDecimalString }),
        response: { 200: DisposalPreviewDtoSchema },
      },
    },
    async (request) => {
      const preview = await depreciationService.previewDisposal(
        request.params.id,
        request.query.proceeds,
      );
      return toDisposalPreviewDto(preview);
    },
  );

  r.post(
    '/assets/:id/dispose',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['asset-register'],
        summary:
          'Dispose an Asset (AS-05, FR-115) — atomically posts its ASSET_DISPOSAL journal entry, measuring gain or loss against BOOK VALUE rather than cost; each asset can only be disposed once',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        body: DisposeAssetBody,
        response: { 200: AssetDtoSchema },
      },
    },
    async (request) => {
      const asset = await assetRegisterService.disposeAsset({
        assetId: request.params.id,
        disposalProceeds: request.body.disposalProceeds,
        moneyAccountId: request.body.moneyAccountId,
        disposedByFounderId: request.user.founderId,
        entryDate: request.body.entryDate ? toUtcDate(request.body.entryDate) : undefined,
      });
      return toAssetDto(asset, await requireCategory(asset.categoryId));
    },
  );

  // ── FR-116 / FR-123: the supporting schedule ────────────────────────

  r.get(
    '/reports/asset-schedule',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['asset-register'],
        summary:
          'Fixed Asset Schedule (FR-116) and, with assetClass=INTANGIBLE, the Intangible Assets Schedule (FR-123): cost, additions, disposals, depreciation, accumulated depreciation and net book value per category',
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          asOf: DateOnly.optional(),
          from: DateOnly.optional(),
          assetClass: z.nativeEnum(AssetClass).optional(),
        }),
        response: { 200: AssetScheduleReportDtoSchema },
      },
    },
    async (request) => {
      const report = await depreciationService.getAssetScheduleReport({
        asOf: request.query.asOf ? toUtcDate(request.query.asOf) : undefined,
        from: request.query.from ? toUtcDate(request.query.from) : undefined,
        assetClass: request.query.assetClass,
      });
      return toAssetScheduleReportDto(report);
    },
  );
}
