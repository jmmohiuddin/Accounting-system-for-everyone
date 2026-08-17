import { chartOfAccountsHandler } from './chart-of-accounts.js';
import { openingBalancesHandler } from './opening-balances.js';
import { clientsHandler, vendorsHandler } from './parties.js';
import { transactionsHandler } from './transactions.js';
import type { ImportKind, ImportKindHandler } from '../types.js';

/**
 * Every import kind, by name.
 *
 * Typed as a TOTAL record over `ImportKind` deliberately: adding a member
 * to that union without writing its handler fails to compile, rather than
 * producing an endpoint that accepts a kind and then cannot find anything
 * to do with it.
 */
export const HANDLERS: Record<ImportKind, ImportKindHandler<never>> = {
  CHART_OF_ACCOUNTS: chartOfAccountsHandler as ImportKindHandler<never>,
  CLIENTS: clientsHandler as ImportKindHandler<never>,
  VENDORS: vendorsHandler as ImportKindHandler<never>,
  OPENING_BALANCES: openingBalancesHandler as ImportKindHandler<never>,
  TRANSACTIONS: transactionsHandler as ImportKindHandler<never>,
};

export {
  chartOfAccountsHandler,
  clientsHandler,
  openingBalancesHandler,
  transactionsHandler,
  vendorsHandler,
};
