/* eslint-disable no-console -- this is a CLI report; console output is its actual UI */
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';
import {
  applyMigrations,
  decryptDocumentsFromBundle,
  readEncryptedData,
  readManifest,
  restoreAllTables,
  verifyBundleChecksums,
} from '../lib/backup.js';

/**
 * `npm run backup:restore -- <bundleDir> [--force]` — Backup Engine
 * (Architecture §29, founder decision 2026-08-10). CLI-only, real
 * disaster recovery: restores a backup bundle into DATABASE_URL and
 * DOCUMENTS_STORAGE_DIR. Deliberately never a web UI action and requires
 * direct server access to run at all -- per the founder's locked
 * decision, that access requirement plus both founders agreeing
 * out-of-band before running it IS the safeguard (BR-07/BK-06); no
 * dual-confirmation model, API, or approval workflow was built for this.
 *
 * Refuses to run against a target database that already has data unless
 * `--force` is passed -- the one safety net against an accidental
 * destructive restore over a live system.
 */

function parseArgs(argv: string[]): { bundleDir: string; force: boolean } {
  const force = argv.includes('--force');
  const bundleDir = argv.find((a) => a !== '--force');
  if (!bundleDir) {
    throw new Error(
      'Usage: npm run backup:restore -- <bundleDir> [--force]\n' +
        '  <bundleDir> is the path to a backup folder created by backup:create.',
    );
  }
  return { bundleDir: path.resolve(bundleDir), force };
}

async function main(): Promise<void> {
  const { bundleDir, force } = parseArgs(process.argv.slice(2));
  const documentsRoot = path.resolve(process.cwd(), env.DOCUMENTS_STORAGE_DIR);

  console.log('N-FOS Backup Restore');
  console.log('='.repeat(70));
  console.log(`Bundle: ${bundleDir}`);
  console.log('This restores into the DATABASE_URL / DOCUMENTS_STORAGE_DIR configured in .env.');
  console.log();

  console.log(
    '[1/5] Reading manifest and verifying bundle checksums (before touching anything)...',
  );
  const manifest = await readManifest(bundleDir);
  await verifyBundleChecksums(bundleDir, manifest);
  console.log(
    `      done -- ${Object.keys(manifest.tables).length} tables, ${manifest.documents.length} documents, all checksums match`,
  );

  console.log('[2/5] Applying committed migrations to the target schema...');
  applyMigrations(env.DATABASE_URL);
  console.log('      done');

  const client = new PrismaClient();
  try {
    console.log('[3/5] Checking whether the target database already has data...');
    const countRows = await client.$queryRaw<{ count: bigint }[]>`
      SELECT COUNT(*)::bigint AS count FROM founders
    `;
    const count = countRows[0]?.count ?? 0n;
    const targetHasData = count > 0n;
    if (targetHasData && !force) {
      throw new Error(
        `Refusing to restore: the target database already has ${count} founder row(s). ` +
          'This would overwrite live data. Re-run with --force only after both founders have ' +
          'agreed to this restore.',
      );
    }
    console.log(
      targetHasData
        ? '      target has existing data -- proceeding because --force was passed'
        : '      target is empty -- safe to proceed',
    );

    console.log('[4/5] Restoring database tables...');
    const data = await readEncryptedData(bundleDir);
    await restoreAllTables(client, data);
    console.log(`      done -- ${Object.keys(manifest.tables).length} tables restored`);

    console.log('[5/5] Restoring Documents Vault files...');
    await decryptDocumentsFromBundle(bundleDir, manifest, documentsRoot);
    console.log(`      done -- ${manifest.documents.length} document(s) restored`);

    console.log();
    console.log('='.repeat(70));
    console.log('Overall: PASS -- restore complete.');
    console.log(`  Restored from backup created: ${manifest.createdAt}`);
    console.log(
      '  Recommended next step: run `npm run audit:db` and `npm run verify:audit-trail`.',
    );
  } finally {
    await client.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error();
  console.error('='.repeat(70));
  console.error('Overall: FAIL -- restore did not complete. The source backup was not modified.');
  console.error(err);
  process.exitCode = 1;
});
