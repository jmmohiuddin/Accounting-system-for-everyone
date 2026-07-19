import { describe, it, expect } from 'vitest';
import { isLiveDatabaseAvailable, withRollback } from '../../helpers/db-test.js';
import { txRepositories } from '../../helpers/tx-repositories.js';
import { TagServiceImpl } from '../../../src/services/tag-service/tag.service.js';
import { ConflictError, NotFoundError } from '../../../src/errors/AppError.js';
import { ZodError } from 'zod';

const dbAvailable = await isLiveDatabaseAvailable();

function buildService(repos: ReturnType<typeof txRepositories>): TagServiceImpl {
  return new TagServiceImpl(repos.tags, repos.entityTags);
}

// Every fixture name below is prefixed "Test Tag" specifically to never
// collide with TAG-02's seeded starter set (Marketing, Office, Urgent,
// Tax, Recurring, Subscription, Client, Internal) -- these tests run
// against the same database the seed populates (inside a rolled-back
// transaction, but the seeded rows are still visible within it), so a
// fixture reusing one of those exact names would hit a real uniqueness
// conflict that has nothing to do with what the test is checking.

describe.skipIf(!dbAvailable)('TagServiceImpl (live database)', () => {
  it('create() then getById() round-trips', async () => {
    await withRollback(async (tx) => {
      const service = buildService(txRepositories(tx));

      const created = await service.create({ name: 'Test Tag A' });
      const fetched = await service.getById(created.id);

      expect(fetched.name).toBe('Test Tag A');
      expect(fetched.archivedAt).toBeNull();
    });
  });

  it('create() rejects a duplicate name with ConflictError', async () => {
    await withRollback(async (tx) => {
      const service = buildService(txRepositories(tx));
      await service.create({ name: 'Test Tag B' });

      await expect(service.create({ name: 'Test Tag B' })).rejects.toBeInstanceOf(ConflictError);
    });
  });

  it('list() excludes archived tags by default, includes them when asked', async () => {
    await withRollback(async (tx) => {
      const service = buildService(txRepositories(tx));

      const tag = await service.create({ name: 'Test Tag C' });
      await service.archive(tag.id);

      const activeOnly = await service.list();
      expect(activeOnly.find((t) => t.id === tag.id)).toBeUndefined();

      const withArchived = await service.list(true);
      expect(withArchived.find((t) => t.id === tag.id)?.archivedAt).not.toBeNull();
    });
  });

  it('rename() updates the name only -- id and archivedAt are untouched', async () => {
    await withRollback(async (tx) => {
      const service = buildService(txRepositories(tx));

      const created = await service.create({ name: 'Test Tag Old Name' });
      const renamed = await service.rename(created.id, { name: 'Test Tag New Name' });

      expect(renamed.id).toBe(created.id);
      expect(renamed.archivedAt).toBeNull();
      expect(renamed.name).toBe('Test Tag New Name');
    });
  });

  it('rename() rejects an empty name', async () => {
    await withRollback(async (tx) => {
      const service = buildService(txRepositories(tx));
      const created = await service.create({ name: 'Test Tag D' });

      await expect(service.rename(created.id, { name: '' })).rejects.toBeInstanceOf(ZodError);
    });
  });

  it('rename() to an already-taken name raises ConflictError, not a raw Prisma error', async () => {
    await withRollback(async (tx) => {
      const service = buildService(txRepositories(tx));
      await service.create({ name: 'Test Tag E' });
      const other = await service.create({ name: 'Test Tag F' });

      await expect(service.rename(other.id, { name: 'Test Tag E' })).rejects.toBeInstanceOf(
        ConflictError,
      );
    });
  });

  it('rename() raises NotFoundError for an unknown id', async () => {
    await withRollback(async (tx) => {
      const service = buildService(txRepositories(tx));

      await expect(
        service.rename('00000000-0000-7000-8000-000000000000', { name: 'Anything' }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  it('archive() raises NotFoundError for an unknown id', async () => {
    await withRollback(async (tx) => {
      const service = buildService(txRepositories(tx));

      await expect(service.archive('00000000-0000-7000-8000-000000000000')).rejects.toBeInstanceOf(
        NotFoundError,
      );
    });
  });

  // ── Generic entity attachment -- proven with a synthetic entityType, on
  // purpose: no real taggable entity type (Asset Register, Documents
  // Vault, Client/Vendor Due) exists yet, and using a made-up one here is
  // exactly what demonstrates the mechanism doesn't hard-code any real
  // entity type. ──────────────────────────────────────────────────────

  it('attach() then listAttachmentsForEntity() round-trips, tag nested', async () => {
    await withRollback(async (tx) => {
      const service = buildService(txRepositories(tx));
      const tag = await service.create({ name: 'Test Tag G' });
      const entityId = '00000000-0000-7000-8000-0000000000aa';

      const attachment = await service.attach({
        tagId: tag.id,
        entityType: 'synthetic-test-entity',
        entityId,
      });
      expect(attachment.tagId).toBe(tag.id);

      const attachments = await service.listAttachmentsForEntity('synthetic-test-entity', entityId);
      expect(attachments).toHaveLength(1);
      expect(attachments[0]?.tag.name).toBe('Test Tag G');
    });
  });

  it('attach() twice with the same tag+entity raises ConflictError', async () => {
    await withRollback(async (tx) => {
      const service = buildService(txRepositories(tx));
      const tag = await service.create({ name: 'Test Tag H' });
      const entityId = '00000000-0000-7000-8000-0000000000bb';
      const input = { tagId: tag.id, entityType: 'synthetic-test-entity', entityId };

      await service.attach(input);
      await expect(service.attach(input)).rejects.toBeInstanceOf(ConflictError);
    });
  });

  it('attach() with an unknown tagId raises NotFoundError', async () => {
    await withRollback(async (tx) => {
      const service = buildService(txRepositories(tx));

      await expect(
        service.attach({
          tagId: '00000000-0000-7000-8000-000000000000',
          entityType: 'synthetic-test-entity',
          entityId: '00000000-0000-7000-8000-0000000000cc',
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  it('detach() removes the attachment; a second detach raises NotFoundError', async () => {
    await withRollback(async (tx) => {
      const service = buildService(txRepositories(tx));
      const tag = await service.create({ name: 'Test Tag I' });
      const entityId = '00000000-0000-7000-8000-0000000000dd';

      const attachment = await service.attach({
        tagId: tag.id,
        entityType: 'synthetic-test-entity',
        entityId,
      });
      await service.detach(attachment.id);

      const attachments = await service.listAttachmentsForEntity('synthetic-test-entity', entityId);
      expect(attachments).toHaveLength(0);

      await expect(service.detach(attachment.id)).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  it('archiving a tag leaves its existing attachments in place (DL-01/DL-03)', async () => {
    await withRollback(async (tx) => {
      const service = buildService(txRepositories(tx));
      const tag = await service.create({ name: 'Test Tag J' });
      const entityId = '00000000-0000-7000-8000-0000000000ee';

      await service.attach({ tagId: tag.id, entityType: 'synthetic-test-entity', entityId });
      await service.archive(tag.id);

      const attachments = await service.listAttachmentsForEntity('synthetic-test-entity', entityId);
      expect(attachments).toHaveLength(1);
      expect(attachments[0]?.tag.archivedAt).not.toBeNull();
    });
  });

  it('listAttachmentsForEntity() is scoped by BOTH entityType and entityId -- proves genericity', async () => {
    await withRollback(async (tx) => {
      const service = buildService(txRepositories(tx));
      const tag = await service.create({ name: 'Test Tag K' });
      const sameId = '00000000-0000-7000-8000-0000000000ff';

      // Same entityId, two different entityTypes -- must not cross-contaminate.
      await service.attach({ tagId: tag.id, entityType: 'synthetic-type-a', entityId: sameId });

      const forTypeA = await service.listAttachmentsForEntity('synthetic-type-a', sameId);
      const forTypeB = await service.listAttachmentsForEntity('synthetic-type-b', sameId);
      expect(forTypeA).toHaveLength(1);
      expect(forTypeB).toHaveLength(0);
    });
  });
});
