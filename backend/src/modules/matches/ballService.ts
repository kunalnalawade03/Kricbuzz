import type { Ball, Prisma, PrismaClient } from '@prisma/client';
import type { DeliveryOutcome } from '../../cricket/types';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/errors';

type DbClient = PrismaClient | Prisma.TransactionClient;

export async function getLastSequenceNumber(matchId: string, db: DbClient = prisma): Promise<number> {
  const latest = await db.ball.findFirst({
    where: { matchId },
    orderBy: { seq: 'desc' },
    select: { seq: true },
  });
  return latest?.seq ?? 0;
}

export async function getBallsForInnings(
  inningsId: string,
  db: DbClient = prisma,
): Promise<Ball[]> {
  return db.ball.findMany({
    where: { inningsId },
    orderBy: { seq: 'asc' },
  });
}

export async function getBallsSince(
  matchId: string,
  since: number,
  limit?: number,
): Promise<Ball[]> {
  const matchExists = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true },
  });

  if (!matchExists) {
    throw new AppError(404, `Match not found: ${matchId}`, { code: 'MATCH_NOT_FOUND' });
  }

  return prisma.ball.findMany({
    where: {
      matchId,
      seq: { gt: since },
    },
    orderBy: { seq: 'asc' },
    ...(limit ? { take: limit } : {}),
  });
}

export async function createBallRecord(
  params: {
    matchId: string;
    inningsId: string;
    seq: number;
    overNumber: number;
    ballNumber: number;
    batsman: string;
    bowler: string;
    outcome: DeliveryOutcome;
  },
  db: DbClient,
): Promise<Ball> {
  const { outcome } = params;
  return db.ball.create({
    data: {
      matchId: params.matchId,
      inningsId: params.inningsId,
      seq: params.seq,
      overNumber: params.overNumber,
      ballNumber: params.ballNumber,
      isLegal: outcome.isLegal,
      runs: outcome.runs,
      extras: outcome.extras,
      extraType: outcome.extraType,
      wicket: outcome.wicket,
      dismissalType: outcome.dismissalType,
      batsman: params.batsman,
      bowler: params.bowler,
      commentary: outcome.commentary,
    },
  });
}
