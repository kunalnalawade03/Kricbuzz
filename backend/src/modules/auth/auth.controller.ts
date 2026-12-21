import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../../utils/errors';
import { getUserProfile, loginUser, signupUser } from './auth.service';
import type { LoginInput, SignupInput } from './auth.schema';

export async function signupController(
  req: Request<unknown, unknown, SignupInput>,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await signupUser(req.body);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}

export async function loginController(
  req: Request<unknown, unknown, LoginInput>,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await loginUser(req.body);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

export async function meController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError(401, 'Authentication required', { code: 'UNAUTHORIZED' });
    }
    const user = await getUserProfile(req.user.id);
    res.status(200).json({ user });
  } catch (err) {
    next(err);
  }
}

export function adminVerifyController(req: Request, res: Response): void {
  res.status(200).json({
    authorized: true,
    userId: req.user?.id,
    role: req.user?.role,
  });
}
