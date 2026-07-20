import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/lib/prisma.js';
import { AUDIT_CHAIN_GENESIS, computeAuditHash } from '../../src/lib/audit-hash.js';
import { isLiveDatabaseAvailable, getSeededFounders } from '../helpers/db-test.js';

/**
 * Real HTTP mutation -> Event Platform -> audit-chain subscriber ->
 * Postgres, then read back through the Audit Trail API. No password/login
 * flow here (the token is minted directly, same pattern already used in
 * test/api/api-integration.test.ts and api-security.test.ts) — this suite
 * only needs an authenticated session, and going through real login would
 * risk racing auth-flow.test.ts/mfa-flow.test.ts's own password mutations
 * on Maruf/Mohiuddin (both already claimed, per those files' own
 * comments).
 *
 * Assertions here are deliberately robust to CONCURRENT writes from other
 * test files sharing the same live database and the same single global
 * audit chain (vitest runs test files in parallel): this suite never
 * asserts exact global sequence numbers or adjacency between its own two
 * rows, only that each row it created is internally self-consistent
 * (hash matches a fresh recomputation from its own recorded prevHash) and
 * that they appear in the correct relative order for the one entity this
 * test scopes its reads to. Full-chain gap/tamper detection is covered by
 * runAuditTrailVerification's own unit tests against controlled fixtures,
 * not against a live table shared with a parallel test run.
 */

async function auditEventsTableExists(): Promise<boolean> {
  try {
    const rows = await prisma.$queryRaw<{ exists: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'audit_events'
      ) AS "exists"
    `;
    return rows[0]?.exists === true;
  } catch {
    return false;
  }
}

const dbAvailable = await isLiveDatabaseAvailable();
const auditReady = dbAvailable && (await auditEventsTableExists());

describe.skipIf(!auditReady)(
  'Audit Trail (live, requires audit_trail_hash_chain migration)',
  () => {
    let app: FastifyInstance;
    let auth: { authorization: string };
    const createdTagIds: string[] = [];

    beforeAll(async () => {
      app = await buildApp();
      const { maruf } = await getSeededFounders(prisma);
      const token = app.jwt.sign({ founderId: maruf.id, mfaVerified: true });
      auth = { authorization: `Bearer ${token}` };
    });

    afterAll(async () => {
      await prisma.entityTag.deleteMany({ where: { entityId: { in: createdTagIds } } });
      await prisma.tag.deleteMany({ where: { id: { in: createdTagIds } } });
      await app.close();
    });

    /** True iff `row.hash` really is what `computeAuditHash` produces from
     * the row's own recorded content and its own recorded prevHash (or the
     * genesis marker, for a row with a null prevHash). Independent of
     * anything else in the table. */
    function isSelfConsistent(row: {
      sequence: string;
      eventType: string;
      entityType: string | null;
      entityId: string | null;
      founderId: string | null;
      payload: unknown;
      occurredAt: string;
      prevHash: string | null;
      hash: string;
    }): boolean {
      const recomputed = computeAuditHash(
        {
          sequence: row.sequence,
          eventType: row.eventType,
          entityType: row.entityType,
          entityId: row.entityId,
          founderId: row.founderId,
          payload: row.payload,
          occurredAt: row.occurredAt,
        },
        row.prevHash ?? AUDIT_CHAIN_GENESIS,
      );
      return recomputed === row.hash;
    }

    it('a real tag create -> rename -> archive lifecycle produces three self-consistent, correctly-ordered audit rows', async () => {
      const created = await app.inject({
        method: 'POST',
        url: '/api/v1/tags',
        headers: auth,
        payload: { name: `Audit Trail Test Tag ${Date.now()}` },
      });
      expect(created.statusCode).toBe(201);
      const tagId = created.json().id;
      createdTagIds.push(tagId);

      const renamed = await app.inject({
        method: 'PATCH',
        url: `/api/v1/tags/${tagId}`,
        headers: auth,
        payload: { name: `Audit Trail Test Tag Renamed ${Date.now()}` },
      });
      expect(renamed.statusCode).toBe(200);

      const archived = await app.inject({
        method: 'POST',
        url: `/api/v1/tags/${tagId}/archive`,
        headers: auth,
      });
      expect(archived.statusCode).toBe(204);

      // Give the best-effort event-bus subscriber a moment to land its
      // writes — publishing is fire-and-forget from the route's own
      // perspective (POST-COMMIT ONLY, never awaited by the HTTP response).
      await new Promise((resolve) => setTimeout(resolve, 200));

      const trace = await app.inject({
        url: `/api/v1/audit-events/trace/tag/${tagId}`,
        headers: auth,
      });
      expect(trace.statusCode).toBe(200);
      const events = trace.json() as {
        sequence: string;
        eventType: string;
        entityType: string | null;
        entityId: string | null;
        founderId: string | null;
        payload: unknown;
        occurredAt: string;
        prevHash: string | null;
        hash: string;
      }[];

      // API returns newest-first; put back in chronological order for the
      // ordering assertion below.
      const chronological = [...events].reverse();
      expect(chronological.map((e) => e.eventType)).toEqual([
        'tag.created',
        'tag.renamed',
        'tag.archived',
      ]);

      for (const event of events) {
        expect(event.entityType).toBe('tag');
        expect(event.entityId).toBe(tagId);
        expect(event.hash).toMatch(/^[0-9a-f]{64}$/);
        expect(isSelfConsistent(event)).toBe(true);
      }

      // Sequence strictly increases in creation order (globally unique,
      // monotonic — even though other concurrent test files may have
      // interleaved rows between these three, these three keep their
      // relative order).
      const sequences = chronological.map((e) => BigInt(e.sequence));
      expect(sequences[0]! < sequences[1]!).toBe(true);
      expect(sequences[1]! < sequences[2]!).toBe(true);
    });

    it('GET /audit-events supports pagination and eventType filtering', async () => {
      const res = await app.inject({
        url: '/api/v1/audit-events?eventType=tag.created&limit=5',
        headers: auth,
      });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body).toHaveProperty('items');
      expect(body).toHaveProperty('nextCursor');
      for (const item of body.items) {
        expect(item.eventType).toBe('tag.created');
      }
    });

    it('GET /audit-events/:id returns 404 for an unknown id', async () => {
      const res = await app.inject({
        url: '/api/v1/audit-events/019f79e8-51e2-7258-99ed-a3430d3b4bf4',
        headers: auth,
      });
      expect(res.statusCode).toBe(404);
    });

    it('requires authentication', async () => {
      const res = await app.inject({ url: '/api/v1/audit-events' });
      expect(res.statusCode).toBe(401);
    });
  },
);
