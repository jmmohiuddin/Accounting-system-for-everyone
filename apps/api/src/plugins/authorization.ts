import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { AuthorizationError } from '../errors/AppError.js';
import { founderRepository } from '../repositories/founder-repository/founder.repository.js';

/**
 * Authorization policy layer (Phase 1C). N-FOS has exactly two founders
 * with identical, full access (Architecture SEC-01) — there is
 * deliberately NO role hierarchy or permission matrix to invent here;
 * pretending otherwise would be complexity with no subject to protect.
 *
 * What authorization DOES mean in this system:
 *  - the token's founderId must name a founder that exists right now in
 *    the database — a signed-but-orphaned token (founder row gone, or a
 *    token minted before a hypothetical future removal) is refused. This
 *    is the one check a signature alone cannot make.
 *  - `requireFounder` is the standard preHandler chain every business
 *    route uses: authenticate (verify JWT) then authorize (verify the
 *    founder is real).
 *
 * Future policies (BR-07 dual-approval confirmation, fiscal-period lock
 * enforcement at the API edge) attach here as additional named policies,
 * not as inline route code.
 */
// Registration order in app.ts guarantees the auth plugin (which provides
// app.authenticate) is registered before this one.
export default fp(async function authorizationPlugin(app: FastifyInstance) {
  app.decorate(
    'authorizeFounder',
    async function authorizeFounder(request: FastifyRequest, _reply: FastifyReply) {
      const founder = await founderRepository.findById(request.user.founderId);
      if (!founder) {
        throw new AuthorizationError('Token does not belong to a current founder');
      }
    },
  );

  app.decorate('requireFounder', [app.authenticate, app.authorizeFounder]);
});

declare module 'fastify' {
  interface FastifyInstance {
    authorizeFounder: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireFounder: ((request: FastifyRequest, reply: FastifyReply) => Promise<void>)[];
  }
}
