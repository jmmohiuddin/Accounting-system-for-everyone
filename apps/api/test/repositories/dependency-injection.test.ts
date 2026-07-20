import { describe, it, expect } from 'vitest';
import type { Account, Founder } from '@prisma/client';
import type { FounderRepository } from '../../src/repositories/founder-repository/types.js';
import type { AccountRepository } from '../../src/repositories/account-repository/types.js';
import { FounderServiceImpl } from '../../src/services/founder-service/founder.service.js';
import { ChartOfAccountsServiceImpl } from '../../src/services/chart-of-accounts-service/chart-of-accounts.service.js';
import type { BalanceEngine } from '../../src/services/balance-engine/types.js';
import { NotFoundError } from '../../src/errors/AppError.js';

/**
 * Proves the Phase 1B primary goal directly, not by inspection: a Service
 * Layer class constructed with a hand-written, in-memory repository
 * implementation — never touching Prisma, never touching a database at
 * all — still behaves correctly. If a service secretly depended on
 * PrismaClient (imported it, called a method only a real Prisma object
 * has), these fakes would fail to satisfy its constructor's type or its
 * methods would throw immediately. No isLiveDatabaseAvailable() gate on
 * this file — that's the point: it must pass with no database reachable.
 */

function fakeFounder(id: string, name: string): Founder {
  return {
    id,
    name,
    passwordHash: null,
    mfaSecretEncrypted: null,
    mfaEnabled: false,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
  };
}

function fakeAccount(
  overrides: Partial<Account> & Pick<Account, 'id' | 'code' | 'name' | 'type'>,
): Account {
  return {
    equitySubtype: null,
    founderId: null,
    archivedAt: null,
    createdAt: new Date('2026-01-01'),
    ...overrides,
  };
}

class InMemoryFounderRepository implements FounderRepository {
  constructor(private readonly founders: Founder[]) {}

  async findAll(): Promise<Founder[]> {
    return [...this.founders].sort((a, b) => a.name.localeCompare(b.name));
  }

  async findById(id: string): Promise<Founder | null> {
    return this.founders.find((f) => f.id === id) ?? null;
  }

  async findByName(name: string): Promise<Founder | null> {
    return this.founders.find((f) => f.name === name) ?? null;
  }

  async setPasswordHash(id: string, passwordHash: string): Promise<void> {
    const founder = this.founders.find((f) => f.id === id);
    if (founder) {
      founder.passwordHash = passwordHash;
    }
  }

  async setPendingMfaSecret(id: string, encryptedSecret: string): Promise<void> {
    const founder = this.founders.find((f) => f.id === id);
    if (founder) {
      founder.mfaSecretEncrypted = encryptedSecret;
    }
  }

  async enableMfa(id: string): Promise<void> {
    const founder = this.founders.find((f) => f.id === id);
    if (founder) {
      founder.mfaEnabled = true;
    }
  }

  async disableMfa(id: string): Promise<void> {
    const founder = this.founders.find((f) => f.id === id);
    if (founder) {
      founder.mfaEnabled = false;
      founder.mfaSecretEncrypted = null;
    }
  }
}

class InMemoryAccountRepository implements AccountRepository {
  constructor(private readonly accounts: Account[]) {}

  async findMany(
    filter: { type?: Account['type']; includeArchived?: boolean } = {},
  ): Promise<Account[]> {
    return this.accounts.filter(
      (a) =>
        (!filter.type || a.type === filter.type) &&
        (filter.includeArchived || a.archivedAt === null),
    );
  }

  async findByCode(code: string): Promise<Account | null> {
    return this.accounts.find((a) => a.code === code) ?? null;
  }

  async findById(id: string): Promise<Account | null> {
    return this.accounts.find((a) => a.id === id) ?? null;
  }

  async findFirstByFounderAndSubtype(): Promise<Account | null> {
    return null;
  }

  async getByCodeOrThrow(code: string): Promise<Account> {
    const account = await this.findByCode(code);
    if (!account) throw new Error(`not found: ${code}`);
    return account;
  }

  async getByIdOrThrow(id: string): Promise<Account> {
    const account = await this.findById(id);
    if (!account) throw new Error(`not found: ${id}`);
    return account;
  }

  async getFirstByFounderAndSubtypeOrThrow(): Promise<Account> {
    throw new Error('not found');
  }
}

describe('Dependency Injection — Service Layer works against fake, non-Prisma repositories', () => {
  it('FounderServiceImpl reads and reports NotFoundError using only an in-memory FounderRepository', async () => {
    const repo = new InMemoryFounderRepository([
      fakeFounder('f2', 'Bob'),
      fakeFounder('f1', 'Alice'),
    ]);
    const service = new FounderServiceImpl(repo, {} as BalanceEngine);

    const list = await service.listFounders();
    expect(list).toEqual([
      { id: 'f1', name: 'Alice', mfaEnabled: false },
      { id: 'f2', name: 'Bob', mfaEnabled: false },
    ]);

    await expect(service.getFounderById('unknown-id')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('ChartOfAccountsServiceImpl lists and looks up accounts using only an in-memory AccountRepository', async () => {
    const repo = new InMemoryAccountRepository([
      fakeAccount({ id: 'a1', code: '1100', name: 'Bank', type: 'ASSET' }),
      fakeAccount({ id: 'a2', code: '4100', name: 'Revenue', type: 'REVENUE' }),
    ]);
    const service = new ChartOfAccountsServiceImpl(repo);

    const revenueAccounts = await service.list({ type: 'REVENUE' });
    expect(revenueAccounts).toHaveLength(1);
    expect(revenueAccounts[0]?.code).toBe('4100');

    expect(await service.isPostable('1100')).toBe(true);
    expect(await service.isPostable('9999')).toBe(false);

    await expect(service.getByCode('9999')).rejects.toBeInstanceOf(NotFoundError);
  });
});
