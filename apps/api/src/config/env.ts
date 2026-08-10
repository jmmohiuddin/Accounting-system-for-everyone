import { z } from 'zod';

/**
 * Every environment variable the API needs, validated once at startup.
 * A missing or malformed value fails fast here rather than surfacing as a
 * confusing runtime error three layers deep — this is deliberate: a financial
 * system should refuse to start rather than start in a half-configured state.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  HOST: z.string().default('0.0.0.0'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  JWT_ACCESS_SECRET: z.string().min(16, 'JWT_ACCESS_SECRET must be at least 16 characters'),
  JWT_REFRESH_SECRET: z.string().min(16, 'JWT_REFRESH_SECRET must be at least 16 characters'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL: z.string().default('30d'),

  MFA_ISSUER: z.string().default('Nimikh FOS'),
  /// AES-256-GCM key for encrypting TOTP secrets at rest (lib/mfa-encryption.ts)
  /// — 64 hex characters (32 bytes). Generate with `openssl rand -hex 32`.
  /// Deliberately its own key, not reused from JWT_ACCESS_SECRET/
  /// JWT_REFRESH_SECRET: those are signing keys with a different failure
  /// mode (rotation invalidates sessions, not stored data) than an
  /// encryption key (rotation without re-encrypting existing secrets would
  /// strand them undecryptable).
  MFA_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'MFA_ENCRYPTION_KEY must be exactly 64 hex characters (32 bytes)'),

  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
  RATE_LIMIT_WINDOW: z.string().default('1 minute'),

  /// Documents Vault (Architecture §23, founder decision 2026-08-10) --
  /// local disk only, no S3/object-storage dependency. Resolved relative
  /// to the API process's own working directory; created on first use if
  /// missing (lib/document-storage.ts).
  DOCUMENTS_STORAGE_DIR: z.string().default('storage/documents'),

  /// Backup Engine (Architecture §29, founder decision 2026-08-10) -- AES-
  /// 256-GCM key encrypting backup bundles (lib/backup-encryption.ts), 64
  /// hex characters. Deliberately its own key, never reused from
  /// MFA_ENCRYPTION_KEY: a compromised or rotated MFA key must never also
  /// expose backups, and vice versa. Generate with `openssl rand -hex 32`.
  /// Losing this key means every backup encrypted with it is permanently
  /// unrecoverable -- there is no key-recovery mechanism by design.
  BACKUP_ENCRYPTION_KEY: z
    .string()
    .regex(
      /^[0-9a-fA-F]{64}$/,
      'BACKUP_ENCRYPTION_KEY must be exactly 64 hex characters (32 bytes)',
    ),

  /// Where backup bundles are written (lib/backup.ts) -- local disk only.
  /// Deliberately a directory separate from DOCUMENTS_STORAGE_DIR and the
  /// Postgres data volume, so losing one disk/volume can't also take out
  /// its own backup. Resolved relative to the API process's own working
  /// directory; created on first use if missing.
  BACKUP_STORAGE_DIR: z.string().default('storage/backups'),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    // eslint-disable-next-line no-console
    console.error(`Invalid environment configuration:\n${issues}`);
    process.exit(1);
  }
  return parsed.data;
}

export const env = loadEnv();
