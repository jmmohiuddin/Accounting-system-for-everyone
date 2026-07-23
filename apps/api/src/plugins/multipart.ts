import multipart from '@fastify/multipart';
import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';

/**
 * File-upload support (`@fastify/multipart`) — first real consumer is
 * Bank Reconciliation's statement import (Architecture §12.4, CSV
 * ingestion). `apiUpload` on the frontend SDK already anticipated this
 * plugin ("registered as infrastructure ahead of need"); it had not
 * actually been registered here until now.
 *
 * A statement CSV is a small, single, founder-uploaded file — 5 MiB is
 * generous headroom (the app's default JSON body limit is 1 MiB,
 * deliberately much smaller, since no other request needs anywhere near
 * that; a file upload is the one legitimate exception).
 */
export default fp(async function multipartPlugin(app: FastifyInstance) {
  await app.register(multipart, {
    limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  });
  // Deliberately NOT using `attachFieldsToBody` — the statement-import
  // route reads `request.parts()` directly (the documented low-level
  // primitive every attachFieldsToBody mode is itself built on), which
  // keeps file-vs-field handling explicit rather than relying on a
  // convenience mode's exact merged-body shape.
});
