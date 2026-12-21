import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { AppError } from '../../utils/errors';
import { getChatMessagesForMatch, submitChatMessage } from './chat.service';

const chatBodySchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'text cannot be empty')
    .max(500, 'text must be at most 500 characters'),
});

export async function getChatMessagesController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const rawLimit = req.query.limit;
    let limit = 50;
    if (rawLimit !== undefined) {
      const parsed = Number(rawLimit);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
        throw new AppError(400, 'Query parameter "limit" must be an integer between 1 and 100', {
          code: 'INVALID_QUERY',
        });
      }
      limit = parsed;
    }

    const messages = await getChatMessagesForMatch(req.params.id, limit);
    res.status(200).json({ matchId: req.params.id, messages });
  } catch (err) {
    next(err);
  }
}

export async function postChatMessageController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError(401, 'Authentication required', { code: 'UNAUTHORIZED' });
    }

    const parsed = chatBodySchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, 'Invalid chat message payload', {
        code: 'VALIDATION_ERROR',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    const message = await submitChatMessage({
      matchId: req.params.id,
      userId: req.user.id,
      text: parsed.data.text,
    });

    res.status(201).json({ message });
  } catch (err) {
    if (
      err instanceof AppError &&
      err.statusCode === 429 &&
      err.details &&
      typeof (err.details as { retryAfterSeconds?: unknown }).retryAfterSeconds === 'number'
    ) {
      res.setHeader(
        'Retry-After',
        String((err.details as { retryAfterSeconds: number }).retryAfterSeconds),
      );
    }
    next(err);
  }
}
