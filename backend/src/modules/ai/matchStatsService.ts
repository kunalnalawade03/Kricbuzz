import { prisma } from '../../config/prisma';
import {
  calculateRunRate,
  computeOverByOver,
  formatOvers,
  round2,
} from '../../cricket/scoreCalculator';
import type { OverSummary } from '../../cricket/types';
import { AppError } from '../../utils/errors';

export interface VerifiedBatterStat {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  inningsNumbers: number[];
}

export interface VerifiedBowlerStat {
  name: string;
  legalBalls: number;
  overs: string;
  runsConceded: number;
  wickets: number;
  economy: number;
  inningsNumbers: number[];
}

export interface VerifiedInningsStats {
  inningsNumber: number;
  battingTeam: string;
  bowlingTeam: string;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  isCompleted: boolean;
  target: number | null;
  extras: {
    total: number;
    wide: number;
    noBall: number;
    bye: number;
    legBye: number;
  };
  batters: VerifiedBatterStat[];
  bowlers: VerifiedBowlerStat[];
  oversSummary: OverSummary[];
}

export interface VerifiedMatchStats {
  matchId: string;
  title: string;
  teamA: string;
  teamB: string;
  venue: string;
  status: string;
  oversLimit: number;
  currentInnings: number;
  totalDeliveries: number;
  activeInnings: VerifiedInningsStats | null;
  allInnings: VerifiedInningsStats[];
  overallBatters: VerifiedBatterStat[];
  overallBowlers: VerifiedBowlerStat[];
  topScorer: VerifiedBatterStat | null;
  topWicketTaker: VerifiedBowlerStat | null;
  lastOver: OverSummary | null;
  lastCompletedOver: OverSummary | null;
  previousOver: OverSummary | null;
}

function finalizeBatter(b: Omit<VerifiedBatterStat, 'strikeRate'>): VerifiedBatterStat {
  return {
    ...b,
    strikeRate: b.balls > 0 ? round2((b.runs * 100) / b.balls) : 0,
  };
}

function finalizeBowler(bw: Omit<VerifiedBowlerStat, 'overs' | 'economy'>): VerifiedBowlerStat {
  return {
    ...bw,
    overs: formatOvers(bw.legalBalls),
    economy: bw.legalBalls > 0 ? calculateRunRate(bw.runsConceded, bw.legalBalls) : 0,
  };
}

function sortBatters(list: VerifiedBatterStat[]): VerifiedBatterStat[] {
  return [...list].sort((a, b) => {
    if (b.runs !== a.runs) return b.runs - a.runs;
    if (a.balls !== b.balls) return a.balls - b.balls;
    return a.name.localeCompare(b.name);
  });
}

function sortBowlers(list: VerifiedBowlerStat[]): VerifiedBowlerStat[] {
  return [...list].sort((a, b) => {
    if (b.wickets !== a.wickets) return b.wickets - a.wickets;
    if (a.runsConceded !== b.runsConceded) return a.runsConceded - b.runsConceded;
    return a.name.localeCompare(b.name);
  });
}

/**
 * Queries PostgreSQL and computes every authoritative match statistic in backend code.
 * Gemini NEVER computes authoritative totals, run rates, or rankings.
 */
export async function getVerifiedMatchStats(matchId: string): Promise<VerifiedMatchStats> {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    include: {
      innings: {
        orderBy: { inningsNumber: 'asc' },
      },
      balls: {
        orderBy: { seq: 'asc' },
      },
    },
  });

  if (!match) {
    throw new AppError(404, `Match not found: ${matchId}`, { code: 'MATCH_NOT_FOUND' });
  }

  const ballsByInnings = new Map<string, typeof match.balls>();
  for (const ball of match.balls) {
    const group = ballsByInnings.get(ball.inningsId);
    if (group) group.push(ball);
    else ballsByInnings.set(ball.inningsId, [ball]);
  }

  const overallBatterMap = new Map<string, Omit<VerifiedBatterStat, 'strikeRate'>>();
  const overallBowlerMap = new Map<string, Omit<VerifiedBowlerStat, 'overs' | 'economy'>>();

  const allInnings: VerifiedInningsStats[] = match.innings.map((inn, idx) => {
    const innBalls = ballsByInnings.get(inn.id) ?? [];
    const batterMap = new Map<string, Omit<VerifiedBatterStat, 'strikeRate'>>();
    const bowlerMap = new Map<string, Omit<VerifiedBowlerStat, 'overs' | 'economy'>>();

    let totalRuns = 0;
    let wickets = 0;
    let legalBalls = 0;
    const extras = { total: 0, wide: 0, noBall: 0, bye: 0, legBye: 0 };

    for (const ball of innBalls) {
      totalRuns += ball.runs + ball.extras;
      extras.total += ball.extras;
      if (ball.extraType === 'WIDE') extras.wide += ball.extras;
      if (ball.extraType === 'NO_BALL') extras.noBall += ball.extras;
      if (ball.extraType === 'BYE') extras.bye += ball.extras;
      if (ball.extraType === 'LEG_BYE') extras.legBye += ball.extras;
      if (ball.isLegal) legalBalls += 1;
      if (ball.wicket) wickets = Math.min(10, wickets + 1);

      // Batter stats (per innings + overall)
      let b = batterMap.get(ball.batsman);
      if (!b) {
        b = { name: ball.batsman, runs: 0, balls: 0, fours: 0, sixes: 0, inningsNumbers: [inn.inningsNumber] };
        batterMap.set(ball.batsman, b);
      }
      b.runs += ball.runs;
      if (ball.extraType !== 'WIDE') b.balls += 1;
      if (ball.runs === 4) b.fours += 1;
      if (ball.runs === 6) b.sixes += 1;

      let ob = overallBatterMap.get(ball.batsman);
      if (!ob) {
        ob = { name: ball.batsman, runs: 0, balls: 0, fours: 0, sixes: 0, inningsNumbers: [inn.inningsNumber] };
        overallBatterMap.set(ball.batsman, ob);
      } else if (!ob.inningsNumbers.includes(inn.inningsNumber)) {
        ob.inningsNumbers.push(inn.inningsNumber);
      }
      ob.runs += ball.runs;
      if (ball.extraType !== 'WIDE') ob.balls += 1;
      if (ball.runs === 4) ob.fours += 1;
      if (ball.runs === 6) ob.sixes += 1;

      // Bowler stats (per innings + overall; run-outs excluded from bowler wickets; byes/leg-byes excluded from conceded)
      let bw = bowlerMap.get(ball.bowler);
      if (!bw) {
        bw = { name: ball.bowler, legalBalls: 0, runsConceded: 0, wickets: 0, inningsNumbers: [inn.inningsNumber] };
        bowlerMap.set(ball.bowler, bw);
      }
      if (ball.isLegal) bw.legalBalls += 1;
      if (ball.extraType !== 'BYE' && ball.extraType !== 'LEG_BYE') {
        bw.runsConceded += ball.runs + ball.extras;
      }
      if (ball.wicket && ball.dismissalType !== 'RUN_OUT') {
        bw.wickets += 1;
      }

      let obw = overallBowlerMap.get(ball.bowler);
      if (!obw) {
        obw = { name: ball.bowler, legalBalls: 0, runsConceded: 0, wickets: 0, inningsNumbers: [inn.inningsNumber] };
        overallBowlerMap.set(ball.bowler, obw);
      } else if (!obw.inningsNumbers.includes(inn.inningsNumber)) {
        obw.inningsNumbers.push(inn.inningsNumber);
      }
      if (ball.isLegal) obw.legalBalls += 1;
      if (ball.extraType !== 'BYE' && ball.extraType !== 'LEG_BYE') {
        obw.runsConceded += ball.runs + ball.extras;
      }
      if (ball.wicket && ball.dismissalType !== 'RUN_OUT') {
        obw.wickets += 1;
      }
    }

    const prevInnings = idx > 0 ? match.innings[idx - 1] : null;
    const target = inn.inningsNumber % 2 === 0 && prevInnings ? prevInnings.totalRuns + 1 : null;

    return {
      inningsNumber: inn.inningsNumber,
      battingTeam: inn.battingTeam,
      bowlingTeam: inn.bowlingTeam,
      totalRuns,
      wickets,
      legalBalls,
      overs: formatOvers(legalBalls),
      runRate: calculateRunRate(totalRuns, legalBalls),
      isCompleted: inn.isCompleted,
      target,
      extras,
      batters: sortBatters([...batterMap.values()].map(finalizeBatter)),
      bowlers: sortBowlers([...bowlerMap.values()].map(finalizeBowler)),
      oversSummary: computeOverByOver(innBalls),
    };
  });

  const activeInnings =
    allInnings.find((i) => i.inningsNumber === match.currentInnings) ??
    allInnings[allInnings.length - 1] ??
    null;

  const overallBatters = sortBatters([...overallBatterMap.values()].map(finalizeBatter));
  const overallBowlers = sortBowlers([...overallBowlerMap.values()].map(finalizeBowler));

  const activeOvers = activeInnings?.oversSummary ?? [];
  const lastOver = activeOvers.length > 0 ? activeOvers[activeOvers.length - 1] : null;
  const completedOvers = activeOvers.filter((o) => o.legalBalls >= 6);
  const lastCompletedOver =
    completedOvers.length > 0 ? completedOvers[completedOvers.length - 1] : null;
  const previousOver =
    activeOvers.length >= 2 ? activeOvers[activeOvers.length - 2] : lastCompletedOver;

  return {
    matchId: match.id,
    title: match.title,
    teamA: match.teamA,
    teamB: match.teamB,
    venue: match.venue,
    status: match.status,
    oversLimit: match.overs,
    currentInnings: match.currentInnings,
    totalDeliveries: match.balls.length,
    activeInnings,
    allInnings,
    overallBatters,
    overallBowlers,
    topScorer: overallBatters[0] ?? null,
    topWicketTaker:
      overallBowlers.length > 0 && overallBowlers[0].wickets > 0 ? overallBowlers[0] : null,
    lastOver,
    lastCompletedOver,
    previousOver,
  };
}
