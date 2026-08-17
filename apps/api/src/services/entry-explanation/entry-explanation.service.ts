import type { Prisma } from '@prisma/client';
import { NotFoundError } from '../../errors/AppError.js';
import { entryContextRepository } from '../../repositories/entry-context-repository/entry-context.repository.js';
import type {
  EntryContext,
  EntryContextRepository,
} from '../../repositories/entry-context-repository/types.js';
import { balanceEngine } from '../balance-engine/balance-engine.service.js';
import type { BalanceEngine } from '../balance-engine/types.js';
import {
  readCategoryName,
  readMoneyLocationName,
  readMovement,
  readParty,
  writeBalanceSentence,
  writeHeadline,
  writeLineExplanation,
  writeNotes,
} from './phrasing.js';
import type {
  EntryBalanceExplanation,
  EntryExplanation,
  EntryExplanationService,
} from './types.js';

/**
 * The confirmation half of Simple Mode (FR-32, FR-33, FR-182; audit
 * AUD-32). Until now, posting an entry dropped a founder straight onto
 * the accountant-facing view of it — a beginner clicked "Record an
 * Expense" and landed on a table of debits and credits. This service is
 * what the app shows instead.
 *
 * It takes an entry ID and nothing else, which is the entire point (PRD
 * §23.1, TR-TXN-03): the confirmation is generated from what the ledger
 * actually stored, so it cannot describe an amount, an account or a
 * Money Location other than the one that was really posted. Handing it
 * the submitted form would have been simpler and would have made a whole
 * class of "the screen said one thing, the books say another" bug
 * possible; this signature makes that bug unrepresentable.
 *
 * Every figure it returns comes from somewhere that owns figures: the
 * amounts from the posted lines themselves, the balances from Balance
 * Engine (Architecture §31 — the single source for every balance in the
 * system, always derived live). This service adds no arithmetic of its
 * own beyond netting one line's two columns into one figure, and it
 * formats no currency — that is the client's single job (rule A6).
 *
 * The words all live in `phrasing.ts`, which is pure. This file is only
 * the wiring: fetch, ask Balance Engine, assemble.
 */
export class EntryExplanationServiceImpl implements EntryExplanationService {
  constructor(
    private readonly entries: EntryContextRepository = entryContextRepository,
    private readonly balances: BalanceEngine = balanceEngine,
  ) {}

  async explain(entryId: string): Promise<EntryExplanation> {
    const context = await this.entries.findByEntryId(entryId);
    if (!context) {
      throw new NotFoundError(
        `We could not find that record (${entryId}). It may have been removed since this ` +
          'screen loaded — refresh and try again.',
      );
    }

    const movement = readMovement(context.lines);

    return {
      entryId: context.entry.id,
      referenceNumber: context.entry.referenceNumber,
      entryType: context.entry.entryType,
      date: context.entry.entryDate,
      headline: writeHeadline(context, movement),
      moneyLocationName: readMoneyLocationName(movement),
      categoryName: readCategoryName(context, movement),
      party: readParty(context.origin),
      notes: writeNotes(context, movement),
      balances: await this.readResultingBalances(context),
      lines: context.lines.map(writeLineExplanation),
    };
  }

  /**
   * Where everything the entry touched stands NOW — the half of PRD
   * §16.2's acceptance criterion ("the money location, the amount, the
   * category, and the resulting balance") that no amount of clever
   * wording can supply, because it depends on every OTHER entry ever
   * posted.
   *
   * Two passes, deliberately kept apart. A Money Location is a place a
   * founder can physically check, so it is named as one ("your Bank
   * balance"). Everything else is a position in the books — what
   * customers owe, what you owe, what a category has cost so far — and
   * gets phrased accordingly.
   *
   * A money line's GL account is skipped in the second pass on purpose:
   * "your Standard Chartered balance is now X" and "Bank Account(s) now
   * stands at Y" are the same fact told twice, and the second telling is
   * the one written in the chart's language rather than the founder's.
   *
   * `asOf` is deliberately omitted from every call: a confirmation says
   * where things stand now, not where they stood on the entry's date.
   * A backdated entry still leaves today's bank balance as today's bank
   * balance, and that is the number a founder is about to go and check.
   */
  private async readResultingBalances(context: EntryContext): Promise<EntryBalanceExplanation[]> {
    const moneyLocations = new Map<string, { id: string; name: string }>();
    const ledgerAccounts = new Map<string, EntryContext['lines'][number]['account']>();

    for (const { line, account, moneyAccount } of context.lines) {
      if (moneyAccount) {
        moneyLocations.set(moneyAccount.id, { id: moneyAccount.id, name: moneyAccount.name });
      } else if (line.moneyAccountId === null) {
        ledgerAccounts.set(account.id, account);
      }
    }

    // Same reasoning as Balance Engine's own getAllMoneyAccountBalances:
    // each result maps to its subject by explicit key, never by array
    // position, so running the reads concurrently is a free latency win
    // with no correctness risk. An entry has two to four lines.
    const moneyBalances = await Promise.all(
      [...moneyLocations.values()].map(async (location): Promise<EntryBalanceExplanation> => {
        const balance = await this.balances.getMoneyAccountBalance(location.id);
        return {
          scope: 'MONEY_LOCATION',
          moneyAccountId: location.id,
          accountId: null,
          name: location.name,
          balance,
          sentence: writeBalanceSentence('MONEY_LOCATION', location.name, null, balance),
        };
      }),
    );

    const ledgerBalances = await Promise.all(
      [...ledgerAccounts.values()].map(async (account): Promise<EntryBalanceExplanation> => {
        const balance: Prisma.Decimal = await this.balances.getAccountBalance(account.id);
        return {
          scope: 'LEDGER_POSITION',
          moneyAccountId: null,
          accountId: account.id,
          name: account.name,
          balance,
          sentence: writeBalanceSentence('LEDGER_POSITION', account.name, account, balance),
        };
      }),
    );

    // Money first: it is the line a founder recognises and the figure
    // they are most likely to go and verify against a bank app.
    return [...moneyBalances, ...ledgerBalances];
  }
}

export const entryExplanationService = new EntryExplanationServiceImpl();
