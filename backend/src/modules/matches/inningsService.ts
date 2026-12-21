import type { Innings, Prisma, PrismaClient } from '@prisma/client';

type DbClient = PrismaClient | Prisma.TransactionClient;

export async function getActiveInnings(
  matchId: string,
  currentInnings: number,
  db: DbClient,
): Promise<Innings | null> {
  return db.innings.findUnique({
    where: {
      matchId_inningsNumber: {
        matchId,
        inningsNumber: currentInnings,
      },
    },
  });
}

export async function getInningsForMatch(matchId: string, db: DbClient): Promise<Innings[]> {
  return db.innings.findMany({
    where: { matchId },
    orderBy: { inningsNumber: 'asc' },
  });
}

export async function createInnings(
  params: {
    matchId: string;
    inningsNumber: number;
    battingTeam: string;
    bowlingTeam: string;
  },
  db: DbClient,
): Promise<Innings> {
  return db.innings.create({
    data: {
      matchId: params.matchId,
      inningsNumber: params.inningsNumber,
      battingTeam: params.battingTeam,
      bowlingTeam: params.bowlingTeam,
      totalRuns: 0,
      wickets: 0,
      legalBalls: 0,
      isCompleted: false,
    },
  });
}

export async function updateInningsTotals(
  inningsId: string,
  data: {
    totalRuns: number;
    wickets: number;
    legalBalls: number;
    isCompleted?: boolean;
  },
  db: DbClient,
): Promise<Innings> {
  return db.innings.update({
    where: { id: inningsId },
    data,
  });
}
