import Fastify, { type FastifyInstance } from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { env } from './config/env.js';
import { genReqId, loggerOptions } from './config/logger.js';
import auditLogPlugin from './plugins/audit-log.js';
import authPlugin from './plugins/auth.js';
import authorizationPlugin from './plugins/authorization.js';
import errorHandlerPlugin from './plugins/error-handler.js';
import eventPlatformPlugin from './plugins/event-platform.js';
import jwtPlugin from './plugins/jwt.js';
import metricsPlugin from './plugins/metrics.js';
import multipartPlugin from './plugins/multipart.js';
import openapiPlugin from './plugins/openapi.js';
import requestContextPlugin from './plugins/request-context.js';
import securityPlugin from './plugins/security.js';
import websocketPlugin from './plugins/websocket.js';
import accountRoutes from './routes/accounts.js';
import openingBalanceRoutes from './routes/opening-balances.js';
import verificationRoutes from './routes/verification.js';
import adjustmentRoutes from './routes/adjustment.routes.js';
import loanRoutes from './routes/loan.routes.js';
import entryExplanationRoutes from './routes/entry-explanations.js';
import accrualRoutes from './routes/accrual.js';
import closeRoutes from './routes/close.routes.js';
import assetRegisterRoutes from './routes/asset-register.js';
import subscriptionRoutes from './routes/subscriptions.js';
import auditEventRoutes from './routes/audit-events.js';
import alertRoutes from './routes/alerts.js';
import paymentCalendarRoutes from './routes/payment-calendar.js';
import authRoutes from './routes/auth.js';
import clientDueRoutes from './routes/client-due.js';
import dashboardRoutes from './routes/dashboard.js';
import dealRoutes from './routes/deals.js';
import officeExpenseRoutes from './routes/office-expenses.js';
import moneyDepositRoutes from './routes/money-deposits.js';
import budgetRoutes from './routes/budgets.js';
import documentRoutes from './routes/documents.js';
import exportRoutes from './routes/exports.js';
import importRoutes from './routes/imports.js';
import financialRoutes from './routes/financial.js';
import founderRoutes from './routes/founders.js';
import healthRoutes from './routes/health.js';
import journalRoutes from './routes/journal.js';
import moneyAccountRoutes from './routes/money-accounts.js';
import policyRoutes from './routes/policy.js';
import reconciliationRoutes from './routes/reconciliation.js';
import ratioRoutes from './routes/ratios.js';
import reportRoutes from './routes/reports.js';
import tagRoutes from './routes/tags.js';
import timelineRoutes from './routes/timeline.js';
import vendorDueRoutes from './routes/vendor-due.js';
import wsRoutes from './routes/ws.js';

/**
 * Builds (but does not start) the Fastify app. Separated from `index.ts` so
 * tests can build an app instance with `.inject()` without binding a real
 * port (see test/health.test.ts).
 */
export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: loggerOptions,
    genReqId,
    trustProxy: true,
    // Request size limit (SEC-06): no legitimate N-FOS request carries a
    // large payload — journal postings are a handful of fields. 1 MiB is
    // generous headroom while still rejecting abuse cheaply.
    bodyLimit: 1_048_576,
  });

  // Route schemas are zod (fastify-type-provider-zod): the same schema
  // validates the request AND generates the OpenAPI document — the spec
  // can never drift from what the API actually enforces.
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // Order matters: error handling first, then request identity, then
  // security, then observability, then auth, then docs, then realtime,
  // then routes — each later plugin can assume the earlier ones are in
  // place.
  await app.register(errorHandlerPlugin);
  await app.register(requestContextPlugin);
  await app.register(securityPlugin);
  await app.register(metricsPlugin);
  await app.register(auditLogPlugin);
  await app.register(jwtPlugin);
  await app.register(authPlugin);
  await app.register(authorizationPlugin);
  await app.register(openapiPlugin);
  await app.register(websocketPlugin);
  await app.register(multipartPlugin);
  await app.register(eventPlatformPlugin);

  await app.register(healthRoutes, { prefix: '/api/v1' });
  await app.register(authRoutes, { prefix: '/api/v1' });
  await app.register(founderRoutes, { prefix: '/api/v1' });
  await app.register(moneyAccountRoutes, { prefix: '/api/v1' });
  await app.register(accountRoutes, { prefix: '/api/v1' });
  await app.register(policyRoutes, { prefix: '/api/v1' });
  await app.register(openingBalanceRoutes, { prefix: '/api/v1' });
  await app.register(verificationRoutes, { prefix: '/api/v1' });
  await app.register(adjustmentRoutes, { prefix: '/api/v1' });
  await app.register(loanRoutes, { prefix: '/api/v1' });
  await app.register(entryExplanationRoutes, { prefix: '/api/v1' });
  await app.register(accrualRoutes, { prefix: '/api/v1' });
  await app.register(closeRoutes, { prefix: '/api/v1' });
  await app.register(journalRoutes, { prefix: '/api/v1' });
  await app.register(timelineRoutes, { prefix: '/api/v1' });
  await app.register(reportRoutes, { prefix: '/api/v1' });
  await app.register(ratioRoutes, { prefix: '/api/v1' });
  await app.register(exportRoutes, { prefix: '/api/v1' });
  await app.register(importRoutes, { prefix: '/api/v1' });
  await app.register(financialRoutes, { prefix: '/api/v1' });
  await app.register(dashboardRoutes, { prefix: '/api/v1' });
  await app.register(tagRoutes, { prefix: '/api/v1' });
  await app.register(auditEventRoutes, { prefix: '/api/v1' });
  await app.register(reconciliationRoutes, { prefix: '/api/v1' });
  await app.register(clientDueRoutes, { prefix: '/api/v1' });
  await app.register(vendorDueRoutes, { prefix: '/api/v1' });
  await app.register(assetRegisterRoutes, { prefix: '/api/v1' });
  await app.register(subscriptionRoutes, { prefix: '/api/v1' });
  await app.register(dealRoutes, { prefix: '/api/v1' });
  await app.register(officeExpenseRoutes, { prefix: '/api/v1' });
  await app.register(moneyDepositRoutes, { prefix: '/api/v1' });
  await app.register(budgetRoutes, { prefix: '/api/v1' });
  await app.register(documentRoutes, { prefix: '/api/v1' });
  await app.register(paymentCalendarRoutes, { prefix: '/api/v1' });
  await app.register(alertRoutes, { prefix: '/api/v1' });
  await app.register(wsRoutes, { prefix: '/api/v1' });

  return app;
}

export { env };
