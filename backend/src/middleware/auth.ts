import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/errors';
import { verifyAuthToken } from '../utils/jwt';
import type { UserRole } from '../types/express';

export function authenticateJWT(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next(new AppError(401, 'Authentication required', { code: 'UNAUTHORIZED' }));
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    next(new AppError(401, 'Authentication token is missing', { code: 'UNAUTHORIZED' }));
    return;
  }

  try {
    const payload = verifyAuthToken(token);
    req.user = {
      id: payload.sub,
      email: payload.email,
      role: payload.role,
    };
    next();
  } catch {
    next(new AppError(401, 'Invalid or expired authentication token', { code: 'INVALID_TOKEN' }));
  }
}

export function authorizeRoles(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, 'Authentication required', { code: 'UNAUTHORIZED' }));
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(
        new AppError(403, 'Insufficient permissions for this resource', {
          code: 'FORBIDDEN',
        }),
      );
      return;
    }

    next();
  };
}
