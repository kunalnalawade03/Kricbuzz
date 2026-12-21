import type { NextFunction, Request, Response } from 'express';
import type { ZodSchema } from 'zod';
import { AppError } from '../utils/errors';

export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      next(
        new AppError(400, 'Validation failed', {
          code: 'VALIDATION_ERROR',
          details: result.error.flatten().fieldErrors,
        }),
      );
      return;
    }

    req.body = result.data;
    next();
  };
}
