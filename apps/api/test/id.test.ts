import { describe, expect, it } from 'vitest';
import { generateId } from '../src/lib/id.js';

describe('generateId (UUIDv7)', () => {
  it('produces a well-formed UUID with the version 7 nibble set (RFC 9562)', () => {
    const id = generateId();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('is monotonically time-sortable, unlike UUIDv4', () => {
    const earlier = generateId();
    const later = generateId();
    expect(earlier < later).toBe(true);
  });

  it('never produces the same id twice across a large batch', () => {
    const ids = new Set(Array.from({ length: 10_000 }, () => generateId()));
    expect(ids.size).toBe(10_000);
  });
});
