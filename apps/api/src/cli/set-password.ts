/* eslint-disable no-console -- this is a CLI; console output is its actual UI */
import { stdin, stdout, argv, exit } from 'node:process';
import * as readline from 'node:readline';
import argon2 from 'argon2';
import { prisma } from '../lib/prisma.js';
import { founderRepository } from '../repositories/founder-repository/founder.repository.js';

/**
 * Sets (or resets) a founder's login password — the ONLY way a password
 * ever gets set in this system. Deliberately a local CLI, not an API
 * endpoint: a private 2-founder system has no self-service signup or
 * password-reset flow to secure, and an unauthenticated "set password"
 * endpoint would be a hole, not a feature. Run on the machine hosting the
 * database:
 *
 *   npm run auth:set-password -- "Abul Bashar Maruf"
 *
 * The password is prompted interactively (never a CLI argument — argv is
 * visible in shell history and process lists).
 */

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: stdin, output: stdout, terminal: true });
    // Mute the echo of typed characters: re-render only the question line.
    const write = stdout.write.bind(stdout);
    let muted = false;
    (stdout as unknown as { write: typeof write }).write = ((chunk: never, ...rest: never[]) => {
      if (muted) return true;
      return write(chunk, ...rest);
    }) as typeof write;

    rl.question(question, (answer) => {
      (stdout as unknown as { write: typeof write }).write = write;
      write('\n');
      rl.close();
      resolve(answer);
    });
    muted = true;
  });
}

async function main() {
  const name = argv[2];
  if (!name) {
    console.error('Usage: npm run auth:set-password -- "<founder name>"');
    exit(1);
  }

  const founder = await founderRepository.findByName(name);
  if (!founder) {
    console.error(`Founder "${name}" does not exist. (Names are exact, including spaces.)`);
    exit(1);
  }

  const password = await promptHidden(`New password for ${founder.name}: `);
  if (password.length < 12) {
    console.error('Password must be at least 12 characters.');
    exit(1);
  }
  const confirmation = await promptHidden('Repeat password: ');
  if (password !== confirmation) {
    console.error('Passwords do not match.');
    exit(1);
  }

  const hash = await argon2.hash(password);
  await founderRepository.setPasswordHash(founder.id, hash);
  console.log(`Password set for ${founder.name}.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
