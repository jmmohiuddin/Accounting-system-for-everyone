/* eslint-disable no-console -- this is a CLI report; console output is its actual UI */
import { readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';
import { generateId } from '../lib/id.js';
import {
  applyMigrations,
  decryptDocumentsFromBundle,
  readEncryptedData,
  readManifest,
  restoreAllTables,
  verifyBundleChecksums,
  verifyTrialBalance,
} from '../lib/backup.js';

/**
 * `npm run backup:verify-drill -- [bundleDir]` — Backup Engine
 * (Architecture §29 BK-04: quarterly restore drill, checked against a
 * trial balance). Proves a backup bundle can actually be restored, not
 * just that it exists: restores it into a disposable scratch database and
 * a disposable temp directory, verifies row counts and the ledger's own
 * debit=credit invariant, then tears everything down. The real database
 * and the real Documents Vault are never opened for writing here --
 * mirrors cli/verify-rollback.ts's scratch-database discipline exactly.
 * Defaults to the most recently created bundle under BACKUP_STORAGE_DIR
 * when no path is given.
 */

const SCRATCH_DB_NAME = 'nfos_backup_drill';

function deriveUrl(base: URL, databaseName: string): string {
  const url = new URL(base.toString());
  url.pathname = `/${databaseName}`;
  return url.toString();
}

async function resolveBundleDir(argBundleDir: string | undefined): Promise<string> {
  if (argBundleDir) return path.resolve(argBundleDir);

  const backupRoot = path.resolve(process.cwd(), env.BACKUP_STORAGE_DIR);
  const entries = await readdir(backupRoot, { withFileTypes: true });
  const bundles = entries
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
  const latest = bundles.at(-1);
  if (!latest) {
    throw new Error(
      `No backup bundles found under ${backupRoot}. Run \`npm run backup:create\` first.`,
    );
  }
  return path.join(backupRoot, latest);
}

async function main(): Promise<void> {
  const bundleDir = await resolveBundleDir(process.argv[2]);
  const scratchDocumentsDir = path.join(tmpdir(), `nfos-backup-drill-${generateId().slice(0, 8)}`);

  const rawUrl = env.DATABASE_URL;
  const base = new URL(rawUrl);
  const realDbName = base.pathname.replace(/^\//, '');
  if (realDbName === SCRATCH_DB_NAME) {
    throw new Error(
      `Refusing to run: the real DATABASE_URL already points at "${SCRATCH_DB_NAME}". ` +
        'This script must never operate on the real database.',
    );
  }
  const scratchUrl = deriveUrl(base, SCRATCH_DB_NAME);
  const adminUrl = deriveUrl(base, 'postgres');

  console.log('N-FOS Backup Verify-Drill');
  console.log('='.repeat(70));
  console.log(`Bundle:           ${bundleDir}`);
  console.log(`Scratch database: ${SCRATCH_DB_NAME} (disposable)`);
  console.log(`Real database (never touched): ${realDbName}`);
  console.log();

  const admin = new PrismaClient({ datasourceUrl: adminUrl });
  try {
    console.log('[1/7] Reading manifest and verifying bundle checksums...');
    const manifest = await readManifest(bundleDir);
    await verifyBundleChecksums(bundleDir, manifest);
    console.log(
      `      done -- ${Object.keys(manifest.tables).length} tables, ${manifest.documents.length} documents, all checksums match`,
    );

    console.log('[2/7] Creating disposable scratch database...');
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${SCRATCH_DB_NAME}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${SCRATCH_DB_NAME}"`);
    console.log('      done');

    console.log('[3/7] Applying committed migrations to the scratch database...');
    applyMigrations(scratchUrl);
    console.log('      done');

    const scratch = new PrismaClient({ datasourceUrl: scratchUrl });
    try {
      console.log('[4/7] Restoring database tables into the scratch database...');
      const data = await readEncryptedData(bundleDir);
      await restoreAllTables(scratch, data);
      console.log('      done');

      console.log('[5/7] Verifying restored row counts match the manifest...');
      for (const [table, expectedCount] of Object.entries(manifest.tables)) {
        const rows = await scratch.$queryRawUnsafe<{ count: bigint }[]>(
          `SELECT COUNT(*)::bigint AS count FROM "${table}"`,
        );
        const actualCount = Number(rows[0]?.count ?? 0n);
        if (actualCount !== expectedCount) {
          throw new Error(
            `Row count mismatch in "${table}": manifest says ${expectedCount}, scratch database has ${actualCount}`,
          );
        }
      }
      console.log(`      done -- ${Object.keys(manifest.tables).length} tables match exactly`);

      console.log('[6/7] Verifying Trial Balance (total debits = total credits)...');
      const balance = await verifyTrialBalance(scratch);
      if (!balance.balanced) {
        throw new Error(
          `Trial Balance FAILED: total debit ${balance.totalDebit} != total credit ${balance.totalCredit}`,
        );
      }
      console.log(`      done -- debit ${balance.totalDebit} = credit ${balance.totalCredit}`);
    } finally {
      await scratch.$disconnect();
    }

    console.log('[7/7] Decrypting Documents Vault files into a disposable temp directory...');
    await decryptDocumentsFromBundle(bundleDir, manifest, scratchDocumentsDir);
    console.log(`      done -- ${manifest.documents.length} document(s) decrypted and verified`);

    console.log();
    console.log('='.repeat(70));
    console.log('Overall: PASS -- this backup bundle restores cleanly and reconciles.');
    console.log(`  Backup created:    ${manifest.createdAt}`);
    console.log(`  Tables verified:   ${Object.keys(manifest.tables).length}`);
    console.log(`  Documents verified: ${manifest.documents.length}`);
    console.log('  The real database and real Documents Vault were never opened for writing.');
  } finally {
    console.log();
    console.log('Tearing down scratch database and temp directory...');
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${SCRATCH_DB_NAME}" WITH (FORCE)`);
    await admin.$disconnect();
    await rm(scratchDocumentsDir, { recursive: true, force: true });
    console.log('  done');
  }
}

main().catch((err: unknown) => {
  console.error();
  console.error('='.repeat(70));
  console.error('Overall: FAIL');
  console.error(err);
  process.exitCode = 1;
});
