import closeWithGrace from 'close-with-grace';
import { buildApp, env } from './app.js';
import { disconnectPrisma } from './lib/prisma.js';
import {
  accountResolver,
  REQUIRED_ACCOUNT_ROLES,
} from './services/account-resolver/account-resolver.service.js';

/**
 * TR-COA-02: every semantic account role the engines depend on must resolve
 * before the server accepts traffic.
 *
 * Without this, a chart missing a role stays invisible until the first user
 * happens to record the one action that needs it, and then gets a 500 with
 * no obvious cause. A missing role is a configuration defect, and a
 * configuration defect should stop the boot rather than one request —
 * "a startup-level error for that business, not a runtime failure at posting
 * time," in TR-COA-02's own words.
 */
async function assertAccountRolesBound(app: Awaited<ReturnType<typeof buildApp>>): Promise<void> {
  const report = await accountResolver.verifyRolesBound(REQUIRED_ACCOUNT_ROLES);
  if (!report.ok) {
    throw new Error(
      `Chart of accounts is missing ${report.missing.length} required semantic ` +
        `role(s): ${report.missing.join(', ')}. Bind each one to an account ` +
        '(see prisma/seed.ts) before starting the API.',
    );
  }
  app.log.info(
    { boundRoles: report.bound.length, requiredRoles: REQUIRED_ACCOUNT_ROLES.length },
    'account role coverage verified (TR-COA-02)',
  );
}

async function main() {
  const app = await buildApp();

  closeWithGrace({ delay: 5000 }, async ({ err }) => {
    if (err) {
      app.log.error({ err }, 'closing app due to unhandled error');
    } else {
      app.log.info('shutting down gracefully');
    }
    await app.close();
    await disconnectPrisma();
  });

  try {
    await assertAccountRolesBound(app);
    await app.listen({ port: env.PORT, host: env.HOST });
  } catch (err) {
    app.log.error({ err }, 'failed to start server');
    process.exit(1);
  }
}

main();
