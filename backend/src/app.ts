import cookieParser from 'cookie-parser';
import cors, { type CorsOptions } from 'cors';
import express, { type Express, type Request, type Response } from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { ForbiddenError } from './common/errors/appError';
import { errorHandler, notFoundHandler } from './common/middleware/errorHandler';
import { requestIdMiddleware } from './common/middleware/requestId';
import { env, type EnvConfig } from './config/env';
import { logger } from './config/logger';
import { authRouter } from './modules/auth/auth.routes';
import { usersRouter, rolesRouter } from './modules/users/users.routes';
import { policiesRouter, policyVersionsRouter } from './modules/policies/policies.routes';
import { acknowledgmentsRouter } from './modules/acknowledgments/acknowledgments.routes';
import { departmentsRouter } from './modules/departments/departments.routes';
import { categoriesRouter } from './modules/categories/categories.routes';
import { documentsRouter } from './modules/documents/documents.routes';
import { notificationsRouter } from './modules/notifications/notifications.routes';
import { auditRouter } from './modules/audit/audit.routes';
import { reportsRouter } from './modules/reports/reports.routes';

export interface CreateAppOptions {
  config?: EnvConfig;
}

function buildCorsOptions(allowedOrigins: string[]): CorsOptions {
  const allowSet = new Set(allowedOrigins);

  return {
    origin: (origin, callback) => {
      // Allow same-origin or non-browser requests (no Origin header)
      if (!origin) {
        callback(null, true);
        return;
      }
      if (allowSet.has(origin)) {
        callback(null, true);
        return;
      }
      callback(new ForbiddenError(`Origin ${origin} is not allowed by CORS`, 'CORS_FORBIDDEN'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id'],
  };
}

/**
 * Creates and configures the Express application with global security,
 * logging, health check, and error handling middleware.
 */
export function createApp(options: CreateAppOptions = {}): Express {
  const config = options.config ?? env;
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(requestIdMiddleware);
  app.use(helmet());
  app.use(cors(buildCorsOptions(config.CORS_ORIGINS)));

  app.use(cookieParser(config.COOKIE_SECRET));

  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.requestId,
      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
    }),
  );

  app.use(express.json({ limit: '1mb' }));

  const healthHandler = (_req: Request, res: Response): void => {
    res.status(200).json({
      success: true,
      data: {
        status: 'ok',
        service: 'gpms-backend',
        environment: config.NODE_ENV,
        timezone: config.ORG_TIMEZONE,
        timestamp: new Date().toISOString(),
        uptimeSeconds: Math.floor(process.uptime()),
      },
    });
  };

  app.get('/health', healthHandler);
  app.get('/api/v1/health', healthHandler);

  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/users', usersRouter);
  app.use('/api/v1/roles', rolesRouter);
  app.use('/api/v1/policies', policiesRouter);
  app.use('/api/v1/policy-versions', policyVersionsRouter);
  app.use('/api/v1/acknowledgments', acknowledgmentsRouter);
  app.use('/api/v1/departments', departmentsRouter);
  app.use('/api/v1/categories', categoriesRouter);
  app.use('/api/v1/documents', documentsRouter);
  app.use('/api/v1/notifications', notificationsRouter);
  app.use('/api/v1/audit-logs', auditRouter);
  app.use('/api/v1/reports', reportsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

