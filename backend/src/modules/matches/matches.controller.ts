import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { AppError } from '../../utils/errors';
import { getBallsSince } from './ballService';
import { getMatchDetailWithScoreboard, listMatchesWithScores } from './matchService';
import { matchSimulator } from './matchSimulator';
import { prisma } from '../../config/prisma';

const simulateBodySchema = z
  .object({
    action: z.enum(['step', 'start', 'stop']).optional().default('step'),
  })
  .optional();

export async function listMatchesController(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const matches = await listMatchesWithScores();
    res.status(200).json({ matches });
  } catch (err) {
    next(err);
  }
}

export async function getMatchByIdController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const detail = await getMatchDetailWithScoreboard(req.params.id);
    res.status(200).json({
      ...detail,
      simulator: matchSimulator.getStatus(req.params.id),
    });
  } catch (err) {
    next(err);
  }
}

export async function getMatchBallsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const rawSince = req.query.since;
    let since = 0;

    if (rawSince !== undefined) {
      const parsed = Number(rawSince);
      if (!Number.isInteger(parsed) || parsed < 0) {
        throw new AppError(400, 'Query parameter "since" must be a non-negative integer', {
          code: 'INVALID_QUERY',
        });
      }
      since = parsed;
    }

    const rawLimit = req.query.limit;
    let limit = 500;
    if (rawLimit !== undefined) {
      const parsedLimit = Number(rawLimit);
      if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 500) {
        throw new AppError(400, 'Query parameter "limit" must be an integer between 1 and 500', {
          code: 'INVALID_QUERY',
        });
      }
      limit = parsedLimit;
    }

    // Fetch one extra row to determine whether more deliveries exist beyond this page.
    const rows = await getBallsSince(req.params.id, since, limit + 1);
    const hasMore = rows.length > limit;
    const balls = hasMore ? rows.slice(0, limit) : rows;
    res.status(200).json({ balls, hasMore });
  } catch (err) {
    next(err);
  }
}

export async function simulateMatchController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const matchId = req.params.id;
    const parsedBody = simulateBodySchema.safeParse(req.body);
    if (!parsedBody.success) {
      throw new AppError(400, 'Invalid simulation request body', {
        code: 'VALIDATION_ERROR',
        details: parsedBody.error.flatten().fieldErrors,
      });
    }

    const match = await prisma.match.findUnique({
      where: { id: matchId },
      select: { id: true },
    });
    if (!match) {
      throw new AppError(404, `Match not found: ${matchId}`, { code: 'MATCH_NOT_FOUND' });
    }

    const action = parsedBody.data?.action ?? 'step';

    if (action === 'start') {
      const started = matchSimulator.start(matchId);
      res.status(200).json({
        action: 'start',
        started,
        alreadyRunning: !started,
        simulator: matchSimulator.getStatus(matchId),
      });
      return;
    }

    if (action === 'stop') {
      const stopped = matchSimulator.stop(matchId);
      res.status(200).json({
        action: 'stop',
        stopped,
        simulator: matchSimulator.getStatus(matchId),
      });
      return;
    }

    const event = await matchSimulator.simulateNextBall(matchId);
    res.status(201).json({
      action: 'step',
      ball: event.ball,
      scoreboard: event.scoreboard,
      simulator: matchSimulator.getStatus(matchId),
    });
  } catch (err) {
    next(err);
  }
}
