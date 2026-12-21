import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/errors';
import { matchEventPublisher } from '../../realtime/matchEventPublisher';
import type { WsLeaderboardEntry } from '../../realtime/events';
import {
  getEligibleUpcomingOver,
  scorePredictionBucket,
  type PredictionBucket,
} from './predictionRules';

export interface SubmitPredictionInput {
  userId: string;
  matchId: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
}

/**
 * Aggregates the match leaderboard directly inside PostgreSQL.
 * Deterministic tie-breaking:
 *   1. totalPoints DESC
 *   2. correctPredictions DESC
 *   3. accuracy DESC
 *   4. name ASC
 *   5. userId ASC
 */
export async function getLeaderboardForMatch(matchId: string): Promise<WsLeaderboardEntry[]> {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true },
  });
  if (!match) {
    throw new AppError(404, `Match not found: ${matchId}`, { code: 'MATCH_NOT_FOUND' });
  }

  const rows = await prisma.$queryRaw<
    Array<{
      userId: string;
      name: string;
      totalPoints: bigint;
      correctPredictions: bigint;
      totalPredictions: bigint;
      settledPredictions: bigint;
    }>
  >`
    SELECT
      u."id" AS "userId",
      u."name" AS "name",
      COALESCE(SUM(CASE WHEN p."status" = 'SETTLED' THEN p."pointsAwarded" ELSE 0 END), 0)::bigint AS "totalPoints",
      COUNT(*) FILTER (WHERE p."status" = 'SETTLED' AND p."actualBucket" IS NOT NULL AND p."bucket" = p."actualBucket")::bigint AS "correctPredictions",
      COUNT(*)::bigint AS "totalPredictions",
      COUNT(*) FILTER (WHERE p."status" = 'SETTLED')::bigint AS "settledPredictions"
    FROM "predictions" p
    INNER JOIN "users" u ON u."id" = p."userId"
    WHERE p."matchId" = ${matchId}
    GROUP BY u."id", u."name"
  `;

  const entries = rows
    .map((row) => {
      const totalPoints = Number(row.totalPoints);
      const correctPredictions = Number(row.correctPredictions);
      const totalPredictions = Number(row.totalPredictions);
      const settledPredictions = Number(row.settledPredictions);
      const accuracy =
        settledPredictions > 0
          ? Math.round((correctPredictions / settledPredictions) * 1000) / 10
          : 0;
      return {
        userId: row.userId,
        name: row.name,
        totalPoints,
        correctPredictions,
        totalPredictions,
        settledPredictions,
        accuracy,
      };
    })
    .sort((a, b) => {
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      if (b.correctPredictions !== a.correctPredictions) {
        return b.correctPredictions - a.correctPredictions;
      }
      if (b.accuracy !== a.accuracy) return b.accuracy - a.accuracy;
      const nameCmp = a.name.localeCompare(b.name);
      if (nameCmp !== 0) return nameCmp;
      return a.userId.localeCompare(b.userId);
    });

  return entries.map((entry, idx) => ({
    rank: idx + 1,
    ...entry,
  }));
}

export async function getPredictionContext(matchId: string, userId?: string) {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    include: {
      innings: {
        orderBy: { inningsNumber: 'asc' },
      },
    },
  });

  if (!match) {
    throw new AppError(404, `Match not found: ${matchId}`, { code: 'MATCH_NOT_FOUND' });
  }

  const activeInnings =
    match.innings.find((i) => i.inningsNumber === match.currentInnings) ??
    match.innings[match.innings.length - 1] ??
    null;

  let eligibleOver: number | null = null;
  if (activeInnings) {
    const highestBall = await prisma.ball.findFirst({
      where: { inningsId: activeInnings.id },
      orderBy: { overNumber: 'desc' },
      select: { overNumber: true },
    });

    eligibleOver = getEligibleUpcomingOver({
      maxOvers: match.overs,
      legalBalls: activeInnings.legalBalls,
      highestStartedOver: highestBall?.overNumber ?? 0,
      isCompleted: activeInnings.isCompleted,
    });
  }

  const userPredictions = userId
    ? await prisma.prediction.findMany({
        where: { matchId, userId },
        orderBy: [{ inningsNumber: 'desc' }, { overNumber: 'desc' }],
        take: 25,
      })
    : [];

  return {
    matchId: match.id,
    currentInnings: activeInnings?.inningsNumber ?? match.currentInnings,
    oversLimit: match.overs,
    eligibleOver,
    isOpen: eligibleOver !== null,
    predictions: userPredictions,
  };
}

export async function submitPrediction(input: SubmitPredictionInput) {
  try {
    const result = await prisma.$transaction(async (tx) => {
      const match = await tx.match.findUnique({
        where: { id: input.matchId },
        select: { id: true, overs: true, currentInnings: true, status: true },
      });

      if (!match) {
        throw new AppError(404, `Match not found: ${input.matchId}`, { code: 'MATCH_NOT_FOUND' });
      }

      if (match.status === 'COMPLETED' || match.status === 'ABANDONED') {
        throw new AppError(409, `Match ${match.id} is no longer accepting predictions`, {
          code: 'PREDICTION_LOCKED',
        });
      }

      if (input.over < 1 || input.over > match.overs) {
        throw new AppError(
          400,
          `Over must be between 1 and ${match.overs} for this match`,
          { code: 'INVALID_OVER' },
        );
      }

      const innings = await tx.innings.findUnique({
        where: {
          matchId_inningsNumber: {
            matchId: match.id,
            inningsNumber: input.innings,
          },
        },
      });

      if (!innings) {
        throw new AppError(
          400,
          `Innings ${input.innings} does not exist yet for match ${match.id}`,
          { code: 'INVALID_INNINGS' },
        );
      }

      // Row-level lock serializes prediction submission against concurrent ball simulation
      // so no prediction can ever slip in as OPEN once the target over's first delivery starts.
      await tx.$queryRaw`SELECT "id" FROM "innings" WHERE "id" = ${innings.id} FOR UPDATE`;

      const freshInnings = await tx.innings.findUnique({
        where: { id: innings.id },
      });

      if (!freshInnings || freshInnings.isCompleted || match.currentInnings > input.innings) {
        throw new AppError(409, `Innings ${input.innings} is already completed and locked`, {
          code: 'PREDICTION_LOCKED',
        });
      }

      const highestStartedBall = await tx.ball.findFirst({
        where: { inningsId: freshInnings.id },
        orderBy: { overNumber: 'desc' },
        select: { overNumber: true },
      });

      const eligibleOver = getEligibleUpcomingOver({
        maxOvers: match.overs,
        legalBalls: freshInnings.legalBalls,
        highestStartedOver: highestStartedBall?.overNumber ?? 0,
        isCompleted: freshInnings.isCompleted,
      });

      if (eligibleOver === null || input.over < eligibleOver) {
        throw new AppError(
          409,
          `Predictions for innings ${input.innings}, over ${input.over} are locked`,
          { code: 'PREDICTION_LOCKED' },
        );
      }

      const prediction = await tx.prediction.create({
        data: {
          userId: input.userId,
          matchId: match.id,
          inningsNumber: input.innings,
          overNumber: input.over,
          bucket: input.bucket,
          status: 'OPEN',
        },
      });

      const predictionCount = await tx.prediction.count({
        where: {
          matchId: match.id,
          inningsNumber: input.innings,
          overNumber: input.over,
        },
      });

      return { prediction, predictionCount };
    });

    matchEventPublisher.publish({
      type: 'prediction_submitted',
      matchId: input.matchId,
      innings: input.innings,
      over: input.over,
      predictionCount: result.predictionCount,
    });

    return result.prediction;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new AppError(
        409,
        `You already submitted a prediction for innings ${input.innings}, over ${input.over}`,
        { code: 'DUPLICATE_PREDICTION' },
      );
    }
    throw err;
  }
}

/**
 * Locks OPEN predictions for an over inside the caller's transaction so locking
 * is strictly atomic with committing the first delivery of that over.
 */
export async function lockPredictionsForOverInTx(
  tx: Prisma.TransactionClient,
  matchId: string,
  inningsNumber: number,
  overNumber: number,
): Promise<number> {
  const updated = await tx.prediction.updateMany({
    where: {
      matchId,
      inningsNumber,
      overNumber,
      status: 'OPEN',
    },
    data: {
      status: 'LOCKED',
    },
  });
  return updated.count;
}

/**
 * Locks all remaining OPEN predictions for future overs that never started
 * when an innings ends early (all out or target chased).
 */
export async function lockRemainingPredictionsForInningsInTx(
  tx: Prisma.TransactionClient,
  matchId: string,
  inningsNumber: number,
): Promise<number> {
  const updated = await tx.prediction.updateMany({
    where: {
      matchId,
      inningsNumber,
      status: 'OPEN',
    },
    data: {
      status: 'LOCKED',
    },
  });
  return updated.count;
}

/**
 * Locks any OPEN predictions for an over once its first delivery is committed.
 */
export async function lockPredictionsForOver(
  matchId: string,
  inningsNumber: number,
  overNumber: number,
): Promise<number> {
  const count = await prisma.$transaction((tx) =>
    lockPredictionsForOverInTx(tx, matchId, inningsNumber, overNumber),
  );

  if (count > 0) {
    matchEventPublisher.publish({
      type: 'prediction_locked',
      matchId,
      innings: inningsNumber,
      over: overNumber,
      lockedCount: count,
    });
  }

  return count;
}

/**
 * Settles all unsettled predictions for a completed (or innings-ended incomplete) over.
 * Fully idempotent: runs inside a transaction and only updates rows where settledAt IS NULL.
 * Computes actual over runs strictly from persisted Ball records (bat runs + all extras).
 */
export async function settleOverPredictions(
  matchId: string,
  inningsId: string,
  inningsNumber: number,
  overNumber: number,
): Promise<{ settledCount: number; actualRuns: number; actualBucket: PredictionBucket } | null> {
  const outcome = await prisma.$transaction(async (tx) => {
    const unsettled = await tx.prediction.findMany({
      where: {
        matchId,
        inningsNumber,
        overNumber,
        status: { in: ['OPEN', 'LOCKED'] },
        settledAt: null,
      },
    });

    if (unsettled.length === 0) {
      return null;
    }

    const overBalls = await tx.ball.findMany({
      where: {
        inningsId,
        overNumber,
      },
      select: { runs: true, extras: true },
    });

    // Never settle an over that has zero deliveries recorded.
    if (overBalls.length === 0) {
      return null;
    }

    const actualRuns = overBalls.reduce((sum, b) => sum + b.runs + b.extras, 0);
    const now = new Date();
    let settledCount = 0;
    let computedActualBucket: PredictionBucket = '0-5';

    for (const pred of unsettled) {
      const scored = scorePredictionBucket(pred.bucket as PredictionBucket, actualRuns);
      computedActualBucket = scored.actualBucket;

      // Atomic idempotent guard ensures points are never awarded twice.
      const res = await tx.prediction.updateMany({
        where: {
          id: pred.id,
          status: { in: ['OPEN', 'LOCKED'] },
          settledAt: null,
        },
        data: {
          status: 'SETTLED',
          actualRuns,
          actualBucket: scored.actualBucket,
          pointsAwarded: scored.pointsAwarded,
          settledAt: now,
        },
      });
      settledCount += res.count;
    }

    if (settledCount === 0) {
      return null;
    }

    return {
      settledCount,
      actualRuns,
      actualBucket: computedActualBucket,
    };
  });

  if (!outcome) {
    return null;
  }

  matchEventPublisher.publish({
    type: 'prediction_settled',
    matchId,
    innings: inningsNumber,
    over: overNumber,
    actualRuns: outcome.actualRuns,
    actualBucket: outcome.actualBucket,
    settledCount: outcome.settledCount,
  });

  const leaderboard = await getLeaderboardForMatch(matchId);
  matchEventPublisher.publish({
    type: 'leaderboard_update',
    matchId,
    leaderboard,
  });

  return outcome;
}
