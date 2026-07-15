import closeWithGrace from 'close-with-grace';
import { buildApp, env } from './app.js';
import { disconnectPrisma } from './lib/prisma.js';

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
    await app.listen({ port: env.PORT, host: env.HOST });
  } catch (err) {
    app.log.error({ err }, 'failed to start server');
    process.exit(1);
  }
}

main();
