import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { AppError } from '../../utils/errors';
import { verifyAuthToken } from '../../utils/jwt';
import { PREDICTION_BUCKETS } from './predictionRules';
import {
  getLeaderboardForMatch,
  getPredictionContext,
  submitPrediction,
} from './predictionService';

const submitPredictionSchema = z.object({
  innings: z.number().int().positive('innings must be a positive integer'),
  over: z.number().int().positive('over must be a positive integer'),
  bucket: z.enum(PREDICTION_BUCKETS, {
    errorMap: () => ({ message: 'bucket must be one of "0-5", "6-10", or "11+"' }),
  }),
});

function getOptionalUserId(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  try {
    return verifyAuthToken(header.slice('Bearer '.length).trim()).sub;
  } catch {
    return undefined;
  }
}

export async function submitPredictionController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError(401, 'Authentication required', { code: 'UNAUTHORIZED' });
    }

    const parsed = submitPredictionSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, 'Invalid prediction payload', {
        code: 'VALIDATION_ERROR',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    const prediction = await submitPrediction({
      userId: req.user.id,
      matchId: req.params.id,
      innings: parsed.data.innings,
      over: parsed.data.over,
      bucket: parsed.data.bucket,
    });

    res.status(201).json({ prediction });
  } catch (err) {
    next(err);
  }
}

export async function getPredictionsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const context = await getPredictionContext(req.params.id, getOptionalUserId(req));
    res.status(200).json(context);
  } catch (err) {
    next(err);
  }
}

export async function getLeaderboardController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const leaderboard = await getLeaderboardForMatch(req.params.id);
    res.status(200).json({ matchId: req.params.id, leaderboard });
  } catch (err) {
    next(err);
  }
}
