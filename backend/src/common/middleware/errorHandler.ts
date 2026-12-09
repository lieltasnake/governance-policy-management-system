import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { AppError, NotFoundError, ValidationError } from '../errors/appError';

interface ErrorResponseBody {
  success: false;
  error: {
    code: string;
    message: string;
    requestId: string;
    details?: Array<{ field?: string; message: string }>;
  };
}

function isMalformedJsonError(err: unknown): err is SyntaxError & { status: number } {
  return (
    err instanceof SyntaxError &&
    'status' in err &&
    typeof err.status === 'number' &&
    err.status === 400 &&
    'body' in err
  );
}

/**
 * Handles unmatched routes by forwarding a 404 NotFoundError to errorHandler.
 */
export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new NotFoundError(`Route ${req.method} ${req.originalUrl} not found`, 'ROUTE_NOT_FOUND'));
}

/**
 * Global Express error-handling middleware returning a consistent JSON envelope
 * without leaking internal stack traces in production.
 */
export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const requestId = req.requestId ?? 'unknown';

  let normalizedError: AppError;

  if (err instanceof AppError) {
    normalizedError = err;
  } else if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({
      field: issue.path.join('.') || undefined,
      message: issue.message,
    }));
    normalizedError = new ValidationError('Request validation failed', details);
  } else if (isMalformedJsonError(err)) {
    normalizedError = new ValidationError('Malformed JSON request body', undefined, 'INVALID_JSON');
  } else {
    normalizedError = new AppError(
      'An unexpected internal error occurred',
      500,
      'INTERNAL_SERVER_ERROR',
      undefined,
      false,
    );
  }

  if (normalizedError.statusCode >= 500) {
    logger.error(
      {
        err,
        requestId,
        method: req.method,
        path: req.originalUrl,
      },
      'Unhandled server error',
    );
  } else if (env.NODE_ENV !== 'test') {
    logger.warn(
      {
        code: normalizedError.code,
        statusCode: normalizedError.statusCode,
        requestId,
        method: req.method,
        path: req.originalUrl,
      },
      normalizedError.message,
    );
  }

  const body: ErrorResponseBody = {
    success: false,
    error: {
      code: normalizedError.code,
      message: normalizedError.message,
      requestId,
      ...(normalizedError.details ? { details: normalizedError.details } : {}),
    },
  };

  res.status(normalizedError.statusCode).json(body);
}
