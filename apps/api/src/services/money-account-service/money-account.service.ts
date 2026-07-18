import { generateId } from '../../lib/id.js';
import { NotFoundError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { moneyAccountRepository } from '../../repositories/money-account-repository/money-account.repository.js';
import type { MoneyAccountRepository } from '../../repositories/money-account-repository/types.js';
import { balanceEngine } from '../balance-engine/balance-engine.service.js';
import type { BalanceEngine } from '../balance-engine/types.js';
import {
  CreateMoneyAccountSchema,
  RenameMoneyAccountSchema,
  type CreateMoneyAccountInput,
  type RenameMoneyAccountInput,
} from './schemas.js';
import type { MoneyAccountService, MoneyAccountWithBalance } from './types.js';

/**
 * Bank/Wallet/Cash instances. Balances are never stored here (Architecture
 * §31) — always read live from Balance Engine.
 *
 * `archive` is deliberately unconditional at this layer: Architecture DL-02
 * says archiving a record WITH financial history is a BR-07-class
 * (dual-approval) action, and one with none is BR-08-class (ordinary) — but
 * that gating decision belongs to the API/Confirmation layer (Phase 1B/1C,
 * not built yet), not this service, which only knows how to perform the
 * archive itself once authorized.
 */
export class MoneyAccountServiceImpl implements MoneyAccountService {
  constructor(
    private readonly moneyAccounts: MoneyAccountRepository = moneyAccountRepository,
    private readonly balances: BalanceEngine = balanceEngine,
    private readonly events: EventPublisher = eventBus,
  ) {}

  async create(input: CreateMoneyAccountInput): Promise<MoneyAccountWithBalance> {
    const parsed = CreateMoneyAccountSchema.parse(input);
    const account = await this.moneyAccounts.create({
      id: generateId(),
      type: parsed.type,
      name: parsed.name,
    });
    this.events.publish(
      createEvent('money-account.created', {
        moneyAccountId: account.id,
        name: account.name,
        moneyAccountType: account.type,
      }),
    );
    return { ...account, balance: await this.balances.getMoneyAccountBalance(account.id) };
  }

  async list(includeArchived = false): Promise<MoneyAccountWithBalance[]> {
    const accounts = await this.moneyAccounts.findMany({ includeArchived });
    return Promise.all(
      accounts.map(async (account) => ({
        ...account,
        balance: await this.balances.getMoneyAccountBalance(account.id),
      })),
    );
  }

  async getById(id: string): Promise<MoneyAccountWithBalance> {
    const account = await this.moneyAccounts.findById(id);
    if (!account) {
      throw new NotFoundError(`Money Account ${id} does not exist`);
    }
    return { ...account, balance: await this.balances.getMoneyAccountBalance(account.id) };
  }

  async archive(id: string): Promise<void> {
    const account = await this.moneyAccounts.findById(id);
    if (!account) {
      throw new NotFoundError(`Money Account ${id} does not exist`);
    }
    await this.moneyAccounts.archive(id);
    this.events.publish(createEvent('money-account.archived', { moneyAccountId: id }));
  }

  /**
   * Metadata-only rename -- `id`, `type`, `archivedAt`, and every
   * journal_lines row that already references this account are untouched
   * (same row, same identity, just a new `name`). Balances and the ledger
   * are never touched by this method; it never calls Balance Engine for
   * anything but the unchanged live balance the caller expects back.
   */
  async rename(id: string, input: RenameMoneyAccountInput): Promise<MoneyAccountWithBalance> {
    const parsed = RenameMoneyAccountSchema.parse(input);
    const existing = await this.moneyAccounts.findById(id);
    if (!existing) {
      throw new NotFoundError(`Money Account ${id} does not exist`);
    }
    const account = await this.moneyAccounts.rename(id, parsed.name);
    this.events.publish(
      createEvent('money-account.renamed', { moneyAccountId: account.id, name: account.name }),
    );
    return { ...account, balance: await this.balances.getMoneyAccountBalance(account.id) };
  }
}

export const moneyAccountService = new MoneyAccountServiceImpl();
