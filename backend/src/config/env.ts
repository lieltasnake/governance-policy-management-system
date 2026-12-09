import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ quiet: true });

function isValidIanaTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((val) =>
      val
        .split(',')
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    ),
  COOKIE_SECRET: z.string().min(32),
  COOKIE_DOMAIN: z.string().optional(),
  ORG_TIMEZONE: z
    .string()
    .trim()
    .min(1)
    .default('UTC')
    .refine(isValidIanaTimeZone, {
      message: 'ORG_TIMEZONE must be a valid IANA time zone identifier (e.g. UTC, America/New_York)',
    }),
  OVERDUE_REMINDER_INTERVAL_DAYS: z.coerce.number().int().min(1).max(365).default(7),
  STORAGE_DIR: z.string().trim().min(1).default('./storage/documents'),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
});

export type EnvConfig = z.infer<typeof envSchema>;

/**
 * Parses and validates environment variables. Fails fast if any required
 * configuration is missing or malformed.
 */
export function loadEnv(rawEnv: NodeJS.ProcessEnv = process.env): EnvConfig {
  const parsed = envSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }
  return parsed.data;
}

export const env: EnvConfig = loadEnv();
