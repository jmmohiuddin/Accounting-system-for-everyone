import type { FastifyServerOptions } from 'fastify';
import { randomUUID } from 'node:crypto';
import { env } from './env.js';

/**
 * Fastify's built-in logger (Pino) configured per environment:
 *  - development: pretty-printed, human-readable
 *  - production/test: structured JSON (safe to ship to a log aggregator later)
 *
 * `genReqId` assigns a request id up front so every log line for a single
 * request — and the error response body (see plugins/error-handler.ts) —
 * shares one correlation id. Per Architecture AT-07, all timestamps that
 * matter for the audit trail are server-assigned; this logger never trusts
 * a client-supplied id or timestamp for that purpose.
 */
export const loggerOptions: FastifyServerOptions['logger'] = {
  level: env.LOG_LEVEL,
  transport:
    env.NODE_ENV === 'development'
      ? {
          target: 'pino-pretty',
          options: {
            translateTime: 'HH:MM:ss Z',
            ignore: 'pid,hostname',
            colorize: true,
          },
        }
      : undefined,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      '*.password',
      '*.token',
      '*.accessToken',
      '*.refreshToken',
      '*.mfaSecret',
    ],
    censor: '[REDACTED]',
  },
};

export function genReqId(): string {
  return randomUUID();
}
