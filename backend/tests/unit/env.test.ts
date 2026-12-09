import { describe, expect, it } from 'vitest';
import { loadEnv } from '../../src/config/env';

const testSecrets = {
  JWT_ACCESS_SECRET: 'test-access-secret-that-is-at-least-32-chars',
  JWT_REFRESH_SECRET: 'test-refresh-secret-that-is-at-least-32-chars',
  COOKIE_SECRET: 'test-cookie-secret-that-is-at-least-32-chars-long',
};

describe('loadEnv', () => {
  it('applies safe defaults when optional variables are omitted', () => {
    const config = loadEnv(testSecrets);
    expect(config.NODE_ENV).toBe('development');
    expect(config.PORT).toBe(3000);
    expect(config.LOG_LEVEL).toBe('info');
    expect(config.CORS_ORIGINS).toEqual([]);
    expect(config.ORG_TIMEZONE).toBe('UTC');
    expect(config.OVERDUE_REMINDER_INTERVAL_DAYS).toBe(7);
    expect(config.ACCESS_TOKEN_TTL_SECONDS).toBe(900);
    expect(config.REFRESH_TOKEN_TTL_DAYS).toBe(30);
    expect(config.COOKIE_SECRET).toBe('test-cookie-secret-that-is-at-least-32-chars-long');
    expect(config.COOKIE_DOMAIN).toBeUndefined();
  });

  it('parses valid custom configuration including CORS_ORIGINS and ORG_TIMEZONE', () => {
    const config = loadEnv({
      ...testSecrets,
      NODE_ENV: 'production',
      PORT: '8080',
      LOG_LEVEL: 'warn',
      CORS_ORIGINS: 'https://gpms.gov.example, https://admin.gpms.gov.example ',
      ORG_TIMEZONE: 'America/New_York',
      OVERDUE_REMINDER_INTERVAL_DAYS: '14',
      ACCESS_TOKEN_TTL_SECONDS: '1800',
      REFRESH_TOKEN_TTL_DAYS: '60',
      COOKIE_DOMAIN: 'gpms.gov.example',
    });

    expect(config.NODE_ENV).toBe('production');
    expect(config.PORT).toBe(8080);
    expect(config.LOG_LEVEL).toBe('warn');
    expect(config.CORS_ORIGINS).toEqual([
      'https://gpms.gov.example',
      'https://admin.gpms.gov.example',
    ]);
    expect(config.ORG_TIMEZONE).toBe('America/New_York');
    expect(config.OVERDUE_REMINDER_INTERVAL_DAYS).toBe(14);
    expect(config.ACCESS_TOKEN_TTL_SECONDS).toBe(1800);
    expect(config.REFRESH_TOKEN_TTL_DAYS).toBe(60);
    expect(config.COOKIE_DOMAIN).toBe('gpms.gov.example');
  });

  it('throws on invalid IANA ORG_TIMEZONE', () => {
    expect(() => loadEnv({ ...testSecrets, ORG_TIMEZONE: 'Mars/Olympus_Mons' })).toThrow(
      /ORG_TIMEZONE must be a valid IANA time zone/,
    );
  });

  it('throws on out-of-range PORT or OVERDUE_REMINDER_INTERVAL_DAYS', () => {
    expect(() => loadEnv({ ...testSecrets, PORT: '70000' })).toThrow(/Invalid environment configuration/);
    expect(() => loadEnv({ ...testSecrets, OVERDUE_REMINDER_INTERVAL_DAYS: '0' })).toThrow(
      /Invalid environment configuration/,
    );
  });

  it('throws on invalid NODE_ENV', () => {
    expect(() => loadEnv({ ...testSecrets, NODE_ENV: 'staging' })).toThrow(/Invalid environment configuration/);
  });

  it('throws on JWT secrets shorter than 32 characters', () => {
    expect(() => loadEnv({ JWT_ACCESS_SECRET: 'short', JWT_REFRESH_SECRET: 'short', COOKIE_SECRET: 'short' })).toThrow(
      /Invalid environment configuration/,
    );
  });

  it('throws on COOKIE_SECRET shorter than 32 characters', () => {
    expect(() => loadEnv({ ...testSecrets, COOKIE_SECRET: 'short' })).toThrow(
      /Invalid environment configuration/,
    );
  });
});