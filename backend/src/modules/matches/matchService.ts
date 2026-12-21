import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import {
  calculateRunRate,
  calculateScoreboardFromBalls,
  formatOvers,
} from '../../cricket/scoreCalculator';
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

/**
 * Lists all matches with current scoreboard summaries.
 * Uses a single batched query for active-innings balls (no N+1 queries).
 */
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

  const activeInningsByMatch = new Map<string, (typeof matches)[number]['innings'][number]>();
  for (const match of matches) {
    const current =
      match.innings.find((i) => i.inningsNumber === match.currentInnings) ??
      match.innings[match.innings.length - 1];
    if (current) {
      activeInningsByMatch.set(match.id, current);
    }
  }

  const activeInningsIds = [...activeInningsByMatch.values()].map((i) => i.id);
  const batchedBalls =
    activeInningsIds.length > 0
      ? await prisma.ball.findMany({
          where: { inningsId: { in: activeInningsIds } },
          orderBy: { seq: 'asc' },
        })
      : [];

  const ballsByInningsId = new Map<string, typeof batchedBalls>();
  for (const ball of batchedBalls) {
    const group = ballsByInningsId.get(ball.inningsId);
    if (group) {
      group.push(ball);
    } else {
      ballsByInningsId.set(ball.inningsId, [ball]);
    }
  }

  return matches.map((match) => {
    const currentInningsRecord = activeInningsByMatch.get(match.id) ?? null;

    let scoreboard: ScoreboardSummary | null = null;
    if (currentInningsRecord) {
      const inningsBalls = ballsByInningsId.get(currentInningsRecord.id) ?? [];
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
  });
}

/**
 * Fetches match detail & scoreboard with bounded queries (safe for matches running indefinitely).
 * - Loads only the active innings' balls to compute full batters/bowler/over-by-over stats.
 * - Uses persisted transactional innings totals for completed innings.
 * - Fetches the latest 24 deliveries via indexed DESC query (never scans full match history).
 */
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

  const currentInningsRecord =
    match.innings.find((i) => i.inningsNumber === match.currentInnings) ??
    match.innings[match.innings.length - 1] ??
    null;

  const [currentInningsBalls, latestBallsDesc] = await Promise.all([
    currentInningsRecord
      ? prisma.ball.findMany({
          where: { inningsId: currentInningsRecord.id },
          orderBy: { seq: 'asc' },
        })
      : Promise.resolve([]),
    prisma.ball.findMany({
      where: { matchId },
      orderBy: { seq: 'desc' },
      take: 24,
      include: {
        aiCommentary: {
          select: {
            text: true,
            status: true,
            errorMessage: true,
            generatedAt: true,
          },
        },
      },
    }),
  ]);

  const recentBalls = [...latestBallsDesc].reverse();
  const lastSeq = recentBalls.length > 0 ? recentBalls[recentBalls.length - 1].seq : 0;

  let scoreboard: ScoreboardSummary | null = null;
  if (currentInningsRecord) {
    scoreboard = calculateScoreboardFromBalls({
      inningsNumber: currentInningsRecord.inningsNumber,
      battingTeam: currentInningsRecord.battingTeam,
      bowlingTeam: currentInningsRecord.bowlingTeam,
      balls: currentInningsBalls,
      isCompleted: currentInningsRecord.isCompleted,
      target: getTargetForInnings(match.innings, currentInningsRecord.inningsNumber),
    });
  }

  const inningsSummaries = match.innings.map((inn) => {
    const target = getTargetForInnings(match.innings, inn.inningsNumber);

    if (currentInningsRecord && inn.id === currentInningsRecord.id && scoreboard) {
      return {
        id: inn.id,
        inningsNumber: inn.inningsNumber,
        battingTeam: inn.battingTeam,
        bowlingTeam: inn.bowlingTeam,
        totalRuns: scoreboard.runs,
        wickets: scoreboard.wickets,
        legalBalls: scoreboard.legalBalls,
        overs: scoreboard.overs,
        runRate: scoreboard.runRate,
        isCompleted: inn.isCompleted,
        target,
      };
    }

    return {
      id: inn.id,
      inningsNumber: inn.inningsNumber,
      battingTeam: inn.battingTeam,
      bowlingTeam: inn.bowlingTeam,
      totalRuns: inn.totalRuns,
      wickets: inn.wickets,
      legalBalls: inn.legalBalls,
      overs: formatOvers(inn.legalBalls),
      runRate: calculateRunRate(inn.totalRuns, inn.legalBalls),
      isCompleted: inn.isCompleted,
      target,
    };
  });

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
    recentBalls,
  };
}
