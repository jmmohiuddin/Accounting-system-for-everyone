import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import { jsonSchemaTransform } from 'fastify-type-provider-zod';
import { env } from '../config/env.js';

/**
 * OpenAPI 3 document generated from the same zod schemas the routes use
 * for validation (fastify-type-provider-zod) — one source of truth, so the
 * spec can never drift from what the API actually enforces.
 *
 *  - Spec JSON: GET /api/v1/openapi.json (always available — the future
 *    web/Android clients and any codegen consume this)
 *  - Interactive docs UI: /api/docs (development only — a private
 *    financial API has no reason to ship an explorable UI in production)
 */
export default fp(async function openapiPlugin(app: FastifyInstance) {
  await app.register(swagger, {
    openapi: {
      openapi: '3.0.3',
      info: {
        title: 'Nimikh FOS API',
        description:
          'Private founders-only financial operating system. Every monetary value is a ' +
          'fixed 2-decimal-place string (never a JSON number). All endpoints except ' +
          'auth and health require a Bearer access token.',
        version: '1.0.0',
      },
      servers: [{ url: '/' }],
      components: {
        securitySchemes: {
          bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        },
      },
    },
    transform: jsonSchemaTransform,
  });

  if (env.NODE_ENV === 'development') {
    await app.register(swaggerUi, { routePrefix: '/api/docs' });
  }

  app.get('/api/v1/openapi.json', { schema: { hide: true } }, async () => app.swagger());
});
