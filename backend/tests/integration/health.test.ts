import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app';
import { errorHandler } from '../../src/common/middleware/errorHandler';
import { requestIdMiddleware } from '../../src/common/middleware/requestId';
import { validate } from '../../src/common/middleware/validate';
import { loadEnv } from '../../src/config/env';

const testSecrets = {
  JWT_ACCESS_SECRET: 'test-access-secret-that-is-at-least-32-chars',
  JWT_REFRESH_SECRET: 'test-refresh-secret-that-is-at-least-32-chars',
  COOKIE_SECRET: 'test-cookie-secret-that-is-at-least-32-chars-long',
};

describe('Step 1 Foundation HTTP & Middleware Integration', () => {
  const testConfig = loadEnv({
    ...testSecrets,
    NODE_ENV: 'test',
    CORS_ORIGINS: 'https://allowed.gpms.local',
    ORG_TIMEZONE: 'UTC',
  });
  const app = createApp({ config: testConfig });

  it('GET /health returns 200 with service metadata and security headers', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.timezone).toBe('UTC');
    expect(res.headers['x-request-id']).toBeDefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('GET /api/v1/health returns 200 and propagates safe X-Request-Id', async () => {
    const customId = 'req-trace-12345678';
    const res = await request(app).get('/api/v1/health').set('X-Request-Id', customId);

    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBe(customId);
  });

  it('rejects unsafe X-Request-Id and generates a fresh UUID', async () => {
    const res = await request(app).get('/health').set('X-Request-Id', '<script>alert(1)</script>');

    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).not.toContain('<script>');
    expect(res.headers['x-request-id']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
  });

  it('allows configured CORS origin and blocks disallowed origin', async () => {
    const allowed = await request(app).get('/health').set('Origin', 'https://allowed.gpms.local');
    expect(allowed.status).toBe(200);
    expect(allowed.headers['access-control-allow-origin']).toBe('https://allowed.gpms.local');

    const blocked = await request(app).get('/health').set('Origin', 'https://evil.example.com');
    expect(blocked.status).toBe(403);
    expect(blocked.body.success).toBe(false);
    expect(blocked.body.error.code).toBe('CORS_FORBIDDEN');
  });

  it('returns structured 404 JSON envelope for unknown routes', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: 'ROUTE_NOT_FOUND',
        message: 'Route GET /api/v1/does-not-exist not found',
        requestId: expect.any(String),
      },
    });
  });

  it('returns 400 INVALID_JSON on malformed JSON body without leaking stack trace', async () => {
    const res = await request(app)
      .post('/health')
      .set('Content-Type', 'application/json')
      .send('{"broken":');

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INVALID_JSON');
    expect(res.body.error.stack).toBeUndefined();
  });

  it('validate middleware returns 400 VALIDATION_ERROR with field details on Zod failure', async () => {
    const miniApp = express();
    miniApp.use(requestIdMiddleware);
    miniApp.use(express.json());
    miniApp.post(
      '/test-validate',
      validate({ body: z.object({ email: z.string().email() }).strict() }),
      (_req, res) => res.status(200).json({ ok: true }),
    );
    miniApp.use(errorHandler);

    const res = await request(miniApp).post('/test-validate').send({ email: 'not-an-email' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toEqual([
      expect.objectContaining({ field: 'email' }),
    ]);
  });

  it('masks unexpected 500 errors without leaking internal details', async () => {
    const miniApp = express();
    miniApp.use(requestIdMiddleware);
    miniApp.get('/boom', () => {
      throw new Error('sensitive db password in stack');
    });
    miniApp.use(errorHandler);

    const res = await request(miniApp).get('/boom');
    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INTERNAL_SERVER_ERROR');
    expect(res.body.error.message).not.toContain('sensitive db password');
  });
});
