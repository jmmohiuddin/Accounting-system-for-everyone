/* eslint-disable no-console -- this is a CLI report; console output is its actual UI */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';
import { generateId } from '../lib/id.js';
import {
  type BackupManifest,
  countRowsPerTable,
  encryptDocumentsIntoBundle,
  exportAllTables,
  verifyBundleChecksums,
  writeEncryptedData,
  writeManifest,
} from '../lib/backup.js';

/**
 * `npm run backup:create` — Backup Engine (Architecture §29, founder
 * decision 2026-08-10). Exports every application table (Prisma-native,
 * no pg_dump/Docker dependency) plus every Documents Vault file into one
 * timestamped, AES-256-GCM-encrypted bundle under BACKUP_STORAGE_DIR, then
 * re-reads and checksum-verifies what was just written before reporting
 * success — a backup that hasn't been checked isn't a backup, it's a
 * guess.
 */

async function main(): Promise<void> {
  const backupRoot = path.resolve(process.cwd(), env.BACKUP_STORAGE_DIR);
  const documentsRoot = path.resolve(process.cwd(), env.DOCUMENTS_STORAGE_DIR);

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const bundleName = `${timestamp}-${generateId().slice(0, 8)}`;
  const bundleDir = path.join(backupRoot, bundleName);
  await mkdir(bundleDir, { recursive: true });

  console.log('N-FOS Backup Create');
  console.log('='.repeat(70));
  console.log(`Bundle:  ${bundleDir}`);
  console.log();

  const client = new PrismaClient();
  try {
    console.log('[1/4] Exporting database tables...');
    const data = await exportAllTables(client);
    const tableCounts = countRowsPerTable(data);
    const totalRows = Object.values(tableCounts).reduce((a, b) => a + b, 0);
    console.log(`      done -- ${Object.keys(tableCounts).length} tables, ${totalRows} rows`);

    console.log('[2/4] Encrypting database export (AES-256-GCM)...');
    const dataFile = await writeEncryptedData(bundleDir, data);
    console.log(`      done -- data.enc, sha256 ${dataFile.checksum}`);

    console.log('[3/4] Encrypting Documents Vault files...');
    const documents = await encryptDocumentsIntoBundle(documentsRoot, bundleDir);
    console.log(`      done -- ${documents.length} document(s) encrypted`);

    const manifest: BackupManifest = {
      version: 1,
      createdAt: new Date().toISOString(),
      tables: tableCounts,
      dataFile,
      documents,
    };
    await writeManifest(bundleDir, manifest);

    console.log('[4/4] Verifying checksums of the bundle just written...');
    await verifyBundleChecksums(bundleDir, manifest);
    console.log('      done -- every file on disk matches its recorded checksum');

    console.log();
    console.log('='.repeat(70));
    console.log('Overall: PASS -- backup created and verified.');
    console.log(`  Location:  ${bundleDir}`);
    console.log(`  Tables:    ${Object.keys(tableCounts).length} (${totalRows} rows total)`);
    console.log(`  Documents: ${documents.length}`);
    console.log('  Encryption: AES-256-GCM, key from BACKUP_ENCRYPTION_KEY');
    console.log();
    console.log(
      '  Reminder: this key is required to restore. Losing it makes this backup unrestorable.',
    );
  } finally {
    await client.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error();
  console.error('='.repeat(70));
  console.error('Overall: FAIL -- backup was not completed');
  console.error(err);
  process.exitCode = 1;
});
