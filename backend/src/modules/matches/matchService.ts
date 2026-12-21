import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { calculateScoreboardFromBalls } from '../../cricket/scoreCalculator';
import type { ScoreboardSummary } from '../../cricket/types';
import { AppError } from '../../utils/errors';

export async function ensureDemoMatch(matchId: string = env.DEMO_MATCH_ID) {
  return prisma.$transaction(async (tx) => {
    const match = await tx.match.upsert({
      where: { id: matchId },
      update: {
        status: 'LIVE',
      },
      create: {
        id: matchId,
        title: 'India vs Australia — Live Demo T20',
        teamA: 'India',
        teamB: 'Australia',
        venue: 'M. Chinnaswamy Stadium, Bengaluru',
        scheduledAt: new Date(),
        status: 'LIVE',
        overs: 20,
        currentInnings: 1,
      },
    });

    await tx.innings.upsert({
      where: {
        matchId_inningsNumber: {
          matchId: match.id,
          inningsNumber: 1,
        },
      },
      update: {},
      create: {
        matchId: match.id,
        inningsNumber: 1,
        battingTeam: match.teamA,
        bowlingTeam: match.teamB,
        totalRuns: 0,
        wickets: 0,
        legalBalls: 0,
        isCompleted: false,
      },
    });

    return match;
  });
}

function getTargetForInnings(
  inningsList: Array<{ inningsNumber: number; totalRuns: number }>,
  inningsNumber: number,
): number | null {
  // Even-numbered innings chase the immediately preceding odd innings total + 1.
  if (inningsNumber % 2 === 0) {
    const previous = inningsList.find((i) => i.inningsNumber === inningsNumber - 1);
    return previous ? previous.totalRuns + 1 : null;
  }
  return null;
}

export async function listMatchesWithScores() {
  const matches = await prisma.match.findMany({
    orderBy: [{ status: 'asc' }, { scheduledAt: 'desc' }],
    include: {
      innings: {
        orderBy: { inningsNumber: 'asc' },
      },
      _count: {
        select: { balls: true },
      },
    },
  });

  const results = await Promise.all(
    matches.map(async (match) => {
      const currentInningsRecord =
        match.innings.find((i) => i.inningsNumber === match.currentInnings) ??
        match.innings[match.innings.length - 1] ??
        null;

      let scoreboard: ScoreboardSummary | null = null;
      if (currentInningsRecord) {
        const inningsBalls = await prisma.ball.findMany({
          where: { inningsId: currentInningsRecord.id },
          orderBy: { seq: 'asc' },
        });
        scoreboard = calculateScoreboardFromBalls({
          inningsNumber: currentInningsRecord.inningsNumber,
          battingTeam: currentInningsRecord.battingTeam,
          bowlingTeam: currentInningsRecord.bowlingTeam,
          balls: inningsBalls,
          isCompleted: currentInningsRecord.isCompleted,
          target: getTargetForInnings(match.innings, currentInningsRecord.inningsNumber),
        });
      }

      return {
        id: match.id,
        title: match.title,
        teamA: match.teamA,
        teamB: match.teamB,
        venue: match.venue,
        scheduledAt: match.scheduledAt,
        status: match.status,
        oversLimit: match.overs,
        currentInnings: match.currentInnings,
        totalDeliveries: match._count.balls,
        createdAt: match.createdAt,
        updatedAt: match.updatedAt,
        scoreboard,
      };
    }),
  );

  return results;
}

export async function getMatchDetailWithScoreboard(matchId: string) {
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

  const allBalls = await prisma.ball.findMany({
    where: { matchId },
    orderBy: { seq: 'asc' },
  });

  const lastSeq = allBalls.length > 0 ? allBalls[allBalls.length - 1].seq : 0;
  const currentInningsRecord =
    match.innings.find((i) => i.inningsNumber === match.currentInnings) ??
    match.innings[match.innings.length - 1] ??
    null;

  const inningsSummaries = match.innings.map((inn) => {
    const innBalls = allBalls.filter((b) => b.inningsId === inn.id);
    const computed = calculateScoreboardFromBalls({
      inningsNumber: inn.inningsNumber,
      battingTeam: inn.battingTeam,
      bowlingTeam: inn.bowlingTeam,
      balls: innBalls,
      isCompleted: inn.isCompleted,
      target: getTargetForInnings(match.innings, inn.inningsNumber),
    });

    return {
      id: inn.id,
      inningsNumber: inn.inningsNumber,
      battingTeam: inn.battingTeam,
      bowlingTeam: inn.bowlingTeam,
      totalRuns: computed.runs,
      wickets: computed.wickets,
      legalBalls: computed.legalBalls,
      overs: computed.overs,
      runRate: computed.runRate,
      isCompleted: inn.isCompleted,
      target: computed.target,
    };
  });

  let scoreboard: ScoreboardSummary | null = null;
  if (currentInningsRecord) {
    const currentBalls = allBalls.filter((b) => b.inningsId === currentInningsRecord.id);
    scoreboard = calculateScoreboardFromBalls({
      inningsNumber: currentInningsRecord.inningsNumber,
      battingTeam: currentInningsRecord.battingTeam,
      bowlingTeam: currentInningsRecord.bowlingTeam,
      balls: currentBalls,
      isCompleted: currentInningsRecord.isCompleted,
      target: getTargetForInnings(match.innings, currentInningsRecord.inningsNumber),
    });
  }

  return {
    match: {
      id: match.id,
      title: match.title,
      teamA: match.teamA,
      teamB: match.teamB,
      venue: match.venue,
      scheduledAt: match.scheduledAt,
      status: match.status,
      oversLimit: match.overs,
      currentInnings: match.currentInnings,
      lastSeq,
      createdAt: match.createdAt,
      updatedAt: match.updatedAt,
    },
    scoreboard,
    innings: inningsSummaries,
    recentBalls: allBalls.slice(-24),
  };
}
