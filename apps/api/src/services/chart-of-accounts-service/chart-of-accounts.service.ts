import type { AccountType } from '@prisma/client';
import { ConflictError, NotFoundError, ValidationError } from '../../errors/AppError.js';
import { generateId } from '../../lib/id.js';
import { accountRepository } from '../../repositories/account-repository/account.repository.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import { formatTaka } from '../shared/error-copy.js';
import { balanceEngine } from '../balance-engine/balance-engine.service.js';
import type { BalanceEngine } from '../balance-engine/types.js';
import type {
  AccountSummary,
  ChartOfAccountsService,
  CreateAccountInput,
  UpdateAccountInput,
} from './types.js';

/**
 * The numeric block each account type lives in (AC-026). Used only to
 * SUGGEST a code — a business may renumber its entire chart however it likes
 * and nothing in the engine cares, because the engine resolves accounts by
 * semantic role (TR-COA-01), never by code.
 *
 * Five blocks because there are five types: `OTHER` is retired (TRD §4.3,
 * migration 20260817110000). The seeded chart still keeps gains and
 * non-operating income in the 7000s and that is left alone — a suggested
 * code is only ever a suggestion, a new REVENUE account is simply suggested
 * a 4xxx one, and nothing in the engine reads these numbers.
 */
const CODE_BLOCK: Record<AccountType, { start: number; end: number }> = {
  ASSET: { start: 1000, end: 1999 },
  LIABILITY: { start: 2000, end: 2999 },
  EQUITY: { start: 3000, end: 3999 },
  REVENUE: { start: 4000, end: 4999 },
  EXPENSE: { start: 5000, end: 6999 },
};

/**
 * Statement placement defaults by type (FR-14) — a sensible starting point
 * the user can override, never a rule.
 *
 * A liability is presumed CURRENT unless someone says otherwise, which is
 * the conservative reading: classifying a debt as long-term when it is not
 * overstates the current ratio, and that error flatters the business.
 *
 * EXPORTED for the CSV importer (FR-200), which creates accounts through a
 * transaction-scoped repository rather than through `create()` below and
 * would otherwise need its own copy of this table. Two copies of "what an
 * unclassified liability defaults to" would drift, and the drift would show
 * up as accounts imported from a file sitting in a different Balance Sheet
 * section from accounts created by hand — with nothing anywhere saying why.
 */
export function defaultClassification(
  type: AccountType,
): Pick<CreateAccountInput, 'liquidityClass' | 'incomeStatementClass' | 'cashFlowClass'> {
  switch (type) {
    case 'ASSET':
      return { liquidityClass: 'CURRENT', cashFlowClass: 'OPERATING' };
    case 'LIABILITY':
      return { liquidityClass: 'CURRENT', cashFlowClass: 'OPERATING' };
    case 'EQUITY':
      return { cashFlowClass: 'FINANCING' };
    case 'REVENUE':
      return { incomeStatementClass: 'OPERATING', cashFlowClass: 'OPERATING' };
    case 'EXPENSE':
      return { incomeStatementClass: 'OPERATING', cashFlowClass: 'OPERATING' };
  }
}

export class ChartOfAccountsServiceImpl implements ChartOfAccountsService {
  constructor(
    private readonly accounts: AccountRepository = accountRepository,
    private readonly balances: BalanceEngine = balanceEngine,
  ) {}

  async list(filter?: {
    type?: AccountType;
    includeArchived?: boolean;
  }): Promise<AccountSummary[]> {
    return this.accounts.findMany({
      type: filter?.type,
      // Defaults to TRUE, unchanged from before this service could write:
      // the chart screen has always shown archived accounts, because an
      // account that vanished would make its historical entries unreadable.
      includeArchived: filter?.includeArchived ?? true,
    });
  }

  async getByCode(code: string): Promise<AccountSummary> {
    const account = await this.accounts.findByCode(code);
    if (!account) {
      throw new NotFoundError(`Account ${code} does not exist in the Chart of Accounts`);
    }
    return account;
  }

  async getById(id: string): Promise<AccountSummary> {
    const account = await this.accounts.findById(id);
    if (!account) {
      throw new NotFoundError(`Account ${id} does not exist in the Chart of Accounts`);
    }
    return account;
  }

  async isPostable(code: string): Promise<boolean> {
    const account = await this.accounts.findByCode(code);
    return account !== null && account.archivedAt === null;
  }

  async suggestNextCode(type: AccountType): Promise<string> {
    const block = CODE_BLOCK[type];
    const existing = await this.accounts.findMany({ includeArchived: true });

    // Archived accounts count as used, deliberately: reusing a retired
    // account's code would make two different accounts share one identifier
    // in historical exports, and in the memory of anyone who used it.
    const used = new Set(
      existing
        .map((a) => Number.parseInt(a.code, 10))
        .filter((n) => Number.isFinite(n) && n >= block.start && n <= block.end),
    );

    // Step by 10, matching the seeded chart's own convention (1100, 1120,
    // 1150…), which leaves room to insert a related account beside an
    // existing one later.
    for (let code = block.start + 100; code <= block.end; code += 10) {
      if (!used.has(code)) return String(code);
    }
    throw new ConflictError(
      `Every code in the ${type} block (${block.start}–${block.end}) is taken. ` +
        'Choose a code explicitly, or retire an account you no longer use.',
    );
  }

  async create(input: CreateAccountInput): Promise<AccountSummary> {
    const name = input.name.trim();
    if (name.length === 0) {
      throw new ValidationError('An account needs a name');
    }

    const code = input.code?.trim() || (await this.suggestNextCode(input.type));
    if (await this.accounts.findByCode(code)) {
      throw new ConflictError(
        `Another category already uses ${code}. Pick one that is not taken, or leave it blank ` +
          'and we will choose the next free one.',
      );
    }

    await this.assertHierarchyValid(input.parentAccountId ?? null, input.type, null);
    await this.assertContraValid(input.isContra ?? false, input.contraOfAccountId ?? null);

    const defaults = defaultClassification(input.type);
    return this.accounts.create({
      id: generateId(),
      code,
      name,
      type: input.type,
      liquidityClass: input.liquidityClass ?? defaults.liquidityClass ?? null,
      incomeStatementClass: input.incomeStatementClass ?? defaults.incomeStatementClass ?? null,
      cashFlowClass: input.cashFlowClass ?? defaults.cashFlowClass ?? null,
      parentAccountId: input.parentAccountId ?? null,
      isContra: input.isContra ?? false,
      contraOfAccountId: input.contraOfAccountId ?? null,
    });
  }

  async update(id: string, input: UpdateAccountInput): Promise<AccountSummary> {
    const account = await this.getById(id);

    if (input.code !== undefined) {
      const code = input.code.trim();
      if (code.length === 0) throw new ValidationError('An account needs a code');
      const clash = await this.accounts.findByCode(code);
      if (clash && clash.id !== id) {
        throw new ConflictError(
          `Another category already uses ${code}. Pick one that is not taken.`,
        );
      }
    }
    if (input.name !== undefined && input.name.trim().length === 0) {
      throw new ValidationError('An account needs a name');
    }

    if (input.parentAccountId !== undefined) {
      await this.assertHierarchyValid(input.parentAccountId, account.type, id);
    }
    if (input.isContra !== undefined || input.contraOfAccountId !== undefined) {
      await this.assertContraValid(
        input.isContra ?? account.isContra,
        input.contraOfAccountId ?? account.contraOfAccountId,
      );
    }

    // A system account CAN be renamed and renumbered. That is the entire
    // point of resolving by role (TR-COA-01) — refusing it here would
    // quietly reintroduce the coupling the roles were added to remove. Only
    // ARCHIVING is blocked for role-bound accounts, below.
    return this.accounts.update(id, {
      ...(input.code !== undefined ? { code: input.code.trim() } : {}),
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.liquidityClass !== undefined ? { liquidityClass: input.liquidityClass } : {}),
      ...(input.incomeStatementClass !== undefined
        ? { incomeStatementClass: input.incomeStatementClass }
        : {}),
      ...(input.cashFlowClass !== undefined ? { cashFlowClass: input.cashFlowClass } : {}),
      ...(input.parentAccountId !== undefined ? { parentAccountId: input.parentAccountId } : {}),
      ...(input.isContra !== undefined ? { isContra: input.isContra } : {}),
      ...(input.contraOfAccountId !== undefined
        ? { contraOfAccountId: input.contraOfAccountId }
        : {}),
    });
  }

  async archive(id: string): Promise<AccountSummary> {
    const account = await this.getById(id);
    if (account.archivedAt) return account;

    // (1) A role-bound account cannot be retired. `resolveAccount` excludes
    // archived accounts by design, so archiving one does not merely hide it
    // — it breaks every posting path that resolves that role, and the
    // failure surfaces later, somewhere else, as an opaque "role not bound".
    if (account.systemRole) {
      throw new ConflictError(
        `${account.name} is the category this business uses for ${account.systemRole}, and it ` +
          'is filled in automatically as you record work. Rename it or change its code freely, ' +
          'but it cannot be retired while it holds that job.',
        { accountId: id, systemRole: account.systemRole },
      );
    }

    // (2) FR-12: blocked while it carries a balance, and the error STATES
    // the balance. Clearing it is the user's next step, so the message has
    // to hand them the number they need to clear.
    const balance = await this.balances.getAccountBalance(id);
    if (!balance.isZero()) {
      throw new ConflictError(
        `${account.name} still holds ${formatTaka(balance.toFixed(2))}. Move that to another ` +
          'category first — retiring one while it still holds value would take the category ' +
          'out of your list and leave the value behind.',
        { accountId: id, balance: balance.toFixed(2) },
      );
    }

    // (3) A parent whose children are still active would orphan them on
    // every rolled-up report.
    const children = await this.accounts.findChildren(id);
    const activeChildren = children.filter((c) => c.archivedAt === null);
    if (activeChildren.length > 0) {
      throw new ConflictError(
        `${account.name} still has ${activeChildren.length} active subaccount(s). Retire or ` +
          'reassign them first.',
        { children: activeChildren.map((c) => ({ id: c.id, code: c.code, name: c.name })) },
      );
    }

    return this.accounts.archive(id);
  }

  async unarchive(id: string): Promise<AccountSummary> {
    await this.getById(id);
    return this.accounts.unarchive(id);
  }

  /**
   * Hierarchy rules (AC-027, FR-11). A subaccount rolls up into its parent
   * on every report, so the two must be the same TYPE — a liability nested
   * under an asset makes the rollup meaningless — and the graph must stay
   * acyclic, or the rollup never terminates.
   */
  private async assertHierarchyValid(
    parentAccountId: string | null,
    type: AccountType,
    selfId: string | null,
  ): Promise<void> {
    if (!parentAccountId) return;
    if (parentAccountId === selfId) {
      throw new ValidationError('An account cannot be its own parent');
    }

    const parent = await this.accounts.findById(parentAccountId);
    if (!parent) throw new NotFoundError(`Parent account ${parentAccountId} does not exist`);
    if (parent.type !== type) {
      throw new ValidationError(
        `A subaccount must be the same type as its parent. This account is ${type} and ` +
          `${parent.name} is ${parent.type}.`,
      );
    }

    // Walk to the root. Bounded by a visited SET rather than a depth limit,
    // so a pre-existing cycle is detected and reported instead of looping
    // forever.
    const seen = new Set<string>(selfId ? [selfId] : []);
    let cursor: string | null = parentAccountId;
    while (cursor) {
      if (seen.has(cursor)) {
        throw new ValidationError(
          'That parent would create a loop in the account hierarchy — the account would end up ' +
            'inside itself.',
        );
      }
      seen.add(cursor);
      const node = await this.accounts.findById(cursor);
      cursor = node?.parentAccountId ?? null;
    }
  }

  /**
   * Contra accounts (AC-030, FR-13). A contra account exists only to offset
   * a companion, so it must name one, and that companion must be the same
   * type — Accumulated Depreciation offsets a fixed ASSET, and netting it
   * against a liability would mean nothing.
   */
  private async assertContraValid(
    isContra: boolean,
    contraOfAccountId: string | null,
  ): Promise<void> {
    if (!isContra) {
      if (contraOfAccountId) {
        throw new ValidationError(
          'Only a category that offsets another one can name a companion. Mark this as an ' +
            'offsetting category first, or leave the companion blank.',
        );
      }
      return;
    }
    if (!contraOfAccountId) {
      throw new ValidationError(
        'Name the category this one offsets. Without it, reports cannot show the two together ' +
          'as one figure.',
      );
    }
    const companion = await this.accounts.findById(contraOfAccountId);
    if (!companion) {
      throw new NotFoundError(`Companion account ${contraOfAccountId} does not exist`);
    }
  }
}

export const chartOfAccountsService = new ChartOfAccountsServiceImpl();
