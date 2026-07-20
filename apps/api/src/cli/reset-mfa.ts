/* eslint-disable no-console -- this is a CLI; console output is its actual UI */
import { argv, exit } from 'node:process';
import { prisma } from '../lib/prisma.js';
import { founderRepository } from '../repositories/founder-repository/founder.repository.js';

/**
 * MFA break-glass reset — the ONLY recovery path for a founder locked out
 * of TOTP (founder decision 2026-07-20: no recovery codes, CLI-only,
 * mirroring the existing `auth:set-password` pattern). Clears the
 * encrypted secret and the enabled flag; the founder re-enrolls from
 * scratch on next login. Deliberately a local CLI, not an API endpoint —
 * the whole point of a break-glass path is that it does not depend on the
 * founder being able to authenticate. Run on the machine hosting the
 * database:
 *
 *   npm run auth:reset-mfa -- "Abul Bashar Maruf"
 */

async function main() {
  const name = argv[2];
  if (!name) {
    console.error('Usage: npm run auth:reset-mfa -- "<founder name>"');
    exit(1);
  }

  const founder = await founderRepository.findByName(name);
  if (!founder) {
    console.error(`Founder "${name}" does not exist. (Names are exact, including spaces.)`);
    exit(1);
    return;
  }

  if (!founder.mfaEnabled && !founder.mfaSecretEncrypted) {
    console.log(`${founder.name} does not have MFA enrolled — nothing to reset.`);
    return;
  }

  await founderRepository.disableMfa(founder.id);
  console.log(`MFA reset for ${founder.name}. They will need to re-enroll from Settings.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
