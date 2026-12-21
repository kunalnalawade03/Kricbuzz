import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/errors';
import { askMatchService } from './askMatchService';
import { GeminiServiceError } from './geminiClient';

const askBodySchema = z.object({
  question: z
    .string()
    .trim()
    .min(2, 'Question must be at least 2 characters')
    .max(300, 'Question must be at most 300 characters'),
});

export async function askMatchController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const parsed = askBodySchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, 'Invalid question payload', {
        code: 'VALIDATION_ERROR',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    const result = await askMatchService.ask(req.params.id, parsed.data.question);
    res.status(200).json({ answer: result.answer });
  } catch (err) {
    if (err instanceof GeminiServiceError) {
      next(
        new AppError(503, err.message, {
          code: err.code,
        }),
      );
      return;
    }
    next(err);
  }
}

export async function getMatchCommentaryController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const rawLimit = req.query.limit;
    const limit = rawLimit !== undefined ? Math.min(100, Math.max(1, Number(rawLimit) || 60)) : 60;
    const commentary = await prisma.commentary.findMany({
      where: { matchId: req.params.id },
      orderBy: { seq: 'desc' },
      take: limit,
      select: {
        seq: true,
        matchId: true,
        text: true,
        status: true,
        generatedAt: true,
      },
    });
    res.status(200).json({ commentary });
  } catch (err) {
    next(err);
  }
}
