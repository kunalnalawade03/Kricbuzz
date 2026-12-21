import { getRosterForTeam } from './teams';
import type {
  BatterStats,
  BowlerStats,
  DeliveryOutcome,
  InningsState,
  OverSummary,
  ScoreboardSummary,
  StoredBallInput,
} from './types';

export const BALLS_PER_OVER = 6;
export const MAX_WICKETS_PER_INNINGS = 10;

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Formats legal ball count into standard cricket overs notation (e.g. 0 -> "0.0", 5 -> "0.5", 6 -> "1.0", 14 -> "2.2").
 * Never divides total deliveries (including wides/no-balls) by 6.
 */
export function formatOvers(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.trunc(legalBalls));
  const completedOvers = Math.floor(safeBalls / BALLS_PER_OVER);
  const ballsInCurrentOver = safeBalls % BALLS_PER_OVER;
  return `${completedOvers}.${ballsInCurrentOver}`;
}

/**
 * Calculates run rate using total runs divided by legal overs (legalBalls / 6).
 * Returns 0 when no legal balls have been bowled yet.
 */
export function calculateRunRate(totalRuns: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return round2((totalRuns * BALLS_PER_OVER) / legalBalls);
}

/**
 * Computes the 1-indexed overNumber and ballNumber slot for the next delivery
 * based strictly on how many legal balls have already been bowled in the innings.
 */
export function getNextDeliveryPosition(legalBalls: number): {
  overNumber: number;
  ballNumber: number;
} {
  const safeBalls = Math.max(0, Math.trunc(legalBalls));
  return {
    overNumber: Math.floor(safeBalls / BALLS_PER_OVER) + 1,
    ballNumber: (safeBalls % BALLS_PER_OVER) + 1,
  };
}

/**
 * Pure transition function applying a single delivery outcome to an innings state.
 * - Legal deliveries increment legalBalls.
 * - Wides and no-balls never increment legalBalls.
 * - Runs off the bat + extras both contribute to totalRuns.
 * - Validates wicket dismissal constraints for wide/no-ball deliveries.
 */
export function applyDeliveryToInnings(
  state: InningsState,
  delivery: DeliveryOutcome,
): InningsState {
  const isIllegalByType = delivery.extraType === 'WIDE' || delivery.extraType === 'NO_BALL';
  const isLegal = isIllegalByType ? false : delivery.isLegal;

  if (delivery.extraType === 'WIDE' && delivery.runs !== 0) {
    throw new Error('Wide deliveries cannot record runs off the bat');
  }

  if (
    delivery.extraType === 'WIDE' &&
    delivery.wicket &&
    delivery.dismissalType !== 'STUMPED' &&
    delivery.dismissalType !== 'RUN_OUT'
  ) {
    throw new Error(`Invalid dismissal type ${delivery.dismissalType} on a WIDE delivery`);
  }

  if (
    delivery.extraType === 'NO_BALL' &&
    delivery.wicket &&
    delivery.dismissalType !== 'RUN_OUT'
  ) {
    throw new Error(`Invalid dismissal type ${delivery.dismissalType} on a NO_BALL delivery`);
  }

  const totalDelta = Math.max(0, delivery.runs) + Math.max(0, delivery.extras);
  const nextWickets = delivery.wicket
    ? Math.min(MAX_WICKETS_PER_INNINGS, state.wickets + 1)
    : state.wickets;

  return {
    totalRuns: state.totalRuns + totalDelta,
    wickets: nextWickets,
    legalBalls: state.legalBalls + (isLegal ? 1 : 0),
  };
}

/** Determines whether batters cross ends (rotate strike) as a result of the delivery itself. */
export function shouldRotateStrikeOnDelivery(delivery: {
  runs: number;
  extras: number;
  extraType: string | null;
}): boolean {
  if (delivery.extraType === 'WIDE') {
    // Standard 1-run wide does not swap ends; additional running extras (e.g. 2 wides) do if odd.
    const ranExtras = Math.max(0, delivery.extras - 1);
    return ranExtras % 2 === 1;
  }

  if (delivery.extraType === 'NO_BALL') {
    // Penalty 1 run does not rotate strike; runs off the bat do if odd.
    return delivery.runs % 2 === 1;
  }

  if (delivery.extraType === 'BYE' || delivery.extraType === 'LEG_BYE') {
    return delivery.extras % 2 === 1;
  }

  return delivery.runs % 2 === 1;
}

export function isInningsComplete(
  state: InningsState,
  maxOvers: number,
  target: number | null = null,
): boolean {
  if (state.wickets >= MAX_WICKETS_PER_INNINGS) return true;
  if (state.legalBalls >= maxOvers * BALLS_PER_OVER) return true;
  if (target !== null && state.totalRuns >= target) return true;
  return false;
}

function formatDeliveryToken(ball: StoredBallInput): string {
  if (ball.wicket) {
    if (ball.extraType === 'WIDE') return 'Wd+W';
    if (ball.extraType === 'NO_BALL') return 'Nb+W';
    return 'W';
  }
  if (ball.extraType === 'WIDE') {
    return ball.extras === 1 ? 'Wd' : `${ball.extras}Wd`;
  }
  if (ball.extraType === 'NO_BALL') {
    return ball.runs === 0 ? 'Nb' : `Nb+${ball.runs}`;
  }
  if (ball.extraType === 'BYE') {
    return `${ball.extras}B`;
  }
  if (ball.extraType === 'LEG_BYE') {
    return `${ball.extras}Lb`;
  }
  return String(ball.runs);
}

export function computeOverByOver(balls: StoredBallInput[]): OverSummary[] {
  const byOver = new Map<number, OverSummary>();

  for (const ball of balls) {
    let summary = byOver.get(ball.overNumber);
    if (!summary) {
      summary = {
        overNumber: ball.overNumber,
        runs: 0,
        extras: 0,
        wickets: 0,
        legalBalls: 0,
        deliveries: [],
      };
      byOver.set(ball.overNumber, summary);
    }

    summary.runs += ball.runs + ball.extras;
    summary.extras += ball.extras;
    summary.wickets += ball.wicket ? 1 : 0;
    summary.legalBalls += ball.isLegal ? 1 : 0;
    summary.deliveries.push(formatDeliveryToken(ball));
  }

  return [...byOver.values()].sort((a, b) => a.overNumber - b.overNumber);
}

function emptyBatter(name: string): BatterStats {
  return { name, runs: 0, balls: 0, fours: 0, sixes: 0, strikeRate: 0 };
}

function emptyBowler(name: string): BowlerStats {
  return { name, legalBalls: 0, overs: '0.0', runsConceded: 0, wickets: 0, economy: 0 };
}

function getBowlerForOver(bowlingTeam: string, overNumber: number): string {
  const roster = getRosterForTeam(bowlingTeam);
  return roster.bowlers[(overNumber - 1) % roster.bowlers.length];
}

export function getNextDeliveryActors(params: {
  battingTeam: string;
  bowlingTeam: string;
  balls: StoredBallInput[];
}): { striker: string; nonStriker: string; bowler: string } {
  const roster = getRosterForTeam(params.battingTeam);
  const orderedBalls = [...params.balls].sort((a, b) => a.seq - b.seq);

  let striker = roster.batters[0];
  let nonStriker = roster.batters[1];
  let nextBatterIdx = 2;
  let legalBalls = 0;

  for (const ball of orderedBalls) {
    if (ball.isLegal) {
      legalBalls += 1;
    }

    if (ball.wicket && nextBatterIdx < roster.batters.length) {
      striker = roster.batters[nextBatterIdx++];
    } else if (shouldRotateStrikeOnDelivery(ball)) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    // Rotate ends at the completion of a legal 6-ball over.
    if (ball.isLegal && legalBalls % BALLS_PER_OVER === 0) {
      [striker, nonStriker] = [nonStriker, striker];
    }
  }

  const { overNumber } = getNextDeliveryPosition(legalBalls);
  const bowler = getBowlerForOver(params.bowlingTeam, overNumber);

  return { striker, nonStriker, bowler };
}

/**
 * Reconstructs the entire innings scoreboard strictly from stored Ball records.
 * Guarantees database ball records are the single source of truth.
 */
export function calculateScoreboardFromBalls(params: {
  inningsNumber: number;
  battingTeam: string;
  bowlingTeam: string;
  balls: StoredBallInput[];
  isCompleted: boolean;
  target?: number | null;
}): ScoreboardSummary {
  const orderedBalls = [...params.balls].sort((a, b) => a.seq - b.seq);
  const battingRoster = getRosterForTeam(params.battingTeam);

  const batterMap = new Map<string, BatterStats>();
  const bowlerMap = new Map<string, BowlerStats>();

  const ensureBatter = (name: string): BatterStats => {
    let b = batterMap.get(name);
    if (!b) {
      b = emptyBatter(name);
      batterMap.set(name, b);
    }
    return b;
  };

  const ensureBowler = (name: string): BowlerStats => {
    let bw = bowlerMap.get(name);
    if (!bw) {
      bw = emptyBowler(name);
      bowlerMap.set(name, bw);
    }
    return bw;
  };

  let totalRuns = 0;
  let wickets = 0;
  let legalBalls = 0;

  let striker = battingRoster.batters[0];
  let nonStriker = battingRoster.batters[1];
  let nextBatterIdx = 2;

  for (const ball of orderedBalls) {
    totalRuns += ball.runs + ball.extras;
    if (ball.isLegal) {
      legalBalls += 1;
    }

    const batter = ensureBatter(ball.batsman);
    batter.runs += ball.runs;
    // Wides do not count as a ball faced by the batter; legal balls & no-balls do.
    if (ball.extraType !== 'WIDE') {
      batter.balls += 1;
    }
    if (ball.runs === 4) batter.fours += 1;
    if (ball.runs === 6) batter.sixes += 1;
    batter.strikeRate = batter.balls > 0 ? round2((batter.runs * 100) / batter.balls) : 0;

    const bowler = ensureBowler(ball.bowler);
    if (ball.isLegal) {
      bowler.legalBalls += 1;
      bowler.overs = formatOvers(bowler.legalBalls);
    }
    // Byes and leg-byes are not charged against the bowler.
    if (ball.extraType !== 'BYE' && ball.extraType !== 'LEG_BYE') {
      bowler.runsConceded += ball.runs + ball.extras;
    }
    // Run-outs are not credited to the bowler.
    if (ball.wicket && ball.dismissalType !== 'RUN_OUT') {
      bowler.wickets += 1;
    }
    bowler.economy =
      bowler.legalBalls > 0 ? calculateRunRate(bowler.runsConceded, bowler.legalBalls) : 0;

    if (ball.wicket) {
      wickets = Math.min(MAX_WICKETS_PER_INNINGS, wickets + 1);
      if (nextBatterIdx < battingRoster.batters.length) {
        striker = battingRoster.batters[nextBatterIdx++];
      }
    } else if (shouldRotateStrikeOnDelivery(ball)) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    if (ball.isLegal && legalBalls % BALLS_PER_OVER === 0) {
      [striker, nonStriker] = [nonStriker, striker];
    }
  }

  const nextOverNumber = getNextDeliveryPosition(legalBalls).overNumber;
  const currentBowlerName = getBowlerForOver(params.bowlingTeam, nextOverNumber);

  return {
    inningsNumber: params.inningsNumber,
    battingTeam: params.battingTeam,
    bowlingTeam: params.bowlingTeam,
    runs: totalRuns,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(totalRuns, legalBalls),
    isCompleted: params.isCompleted,
    target: params.target ?? null,
    currentBatsmen: {
      striker: ensureBatter(striker),
      nonStriker: ensureBatter(nonStriker),
    },
    currentBowler: ensureBowler(currentBowlerName),
    overByOver: computeOverByOver(orderedBalls),
  };
}
