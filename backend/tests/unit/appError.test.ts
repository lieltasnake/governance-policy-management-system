import { describe, expect, it } from 'vitest';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  TooManyRequestsError,
  UnauthorizedError,
  ValidationError,
} from '../../src/common/errors/appError';

describe('AppError hierarchy', () => {
  it('assigns expected status codes and operational flags', () => {
    const errors = [
      { instance: new ValidationError('bad input', [{ field: 'email', message: 'invalid' }]), status: 400, code: 'VALIDATION_ERROR' },
      { instance: new UnauthorizedError(), status: 401, code: 'UNAUTHORIZED' },
      { instance: new ForbiddenError(), status: 403, code: 'FORBIDDEN' },
      { instance: new NotFoundError(), status: 404, code: 'NOT_FOUND' },
      { instance: new ConflictError(), status: 409, code: 'CONFLICT' },
      { instance: new TooManyRequestsError(), status: 429, code: 'TOO_MANY_REQUESTS' },
    ];

    for (const { instance, status, code } of errors) {
      expect(instance).toBeInstanceOf(AppError);
      expect(instance).toBeInstanceOf(Error);
      expect(instance.statusCode).toBe(status);
      expect(instance.code).toBe(code);
      expect(instance.isOperational).toBe(true);
    }
  });
});
