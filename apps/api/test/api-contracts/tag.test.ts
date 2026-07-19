import { describe, it, expect } from 'vitest';
import { toEntityTagDto, toTagDto } from '../../src/api-contracts/tag.js';

describe('toTagDto', () => {
  it('serializes archivedAt as null when active', () => {
    const dto = toTagDto({ id: 't1', name: 'Marketing', archivedAt: null, createdAt: new Date() });
    expect(dto).toEqual({ id: 't1', name: 'Marketing', archivedAt: null });
  });

  it('serializes archivedAt as an ISO string when set', () => {
    const dto = toTagDto({
      id: 't1',
      name: 'Marketing',
      archivedAt: new Date('2026-02-01T00:00:00.000Z'),
      createdAt: new Date(),
    });
    expect(dto.archivedAt).toBe('2026-02-01T00:00:00.000Z');
  });
});

describe('toEntityTagDto', () => {
  it('nests the tag DTO alongside the attachment fields', () => {
    const dto = toEntityTagDto({
      id: 'et1',
      tagId: 't1',
      entityType: 'money-account',
      entityId: 'm1',
      createdAt: new Date(),
      tag: { id: 't1', name: 'Urgent', archivedAt: null, createdAt: new Date() },
    });
    expect(dto).toEqual({
      id: 'et1',
      tagId: 't1',
      entityType: 'money-account',
      entityId: 'm1',
      tag: { id: 't1', name: 'Urgent', archivedAt: null },
    });
  });
});
