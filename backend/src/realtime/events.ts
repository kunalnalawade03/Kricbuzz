import type { Ball } from '@prisma/client';
import type {
  DismissalType,
  ExtraType,
  MatchBallEvent,
  ScoreboardSummary,
} from '../cricket/types';

/**
 * Exact WebSocket wire contract for ball events.
 * Required top-level fields: type, seq, matchId, inningsId, overNumber, ballNumber, runs.
 * These required fields must never be renamed or removed.
 */
export interface WsBallMessage {
  type: 'ball';
  seq: number;
  matchId: string;
  inningsId: string;
  overNumber: number;
  ballNumber: number;
  runs: number;
  inningsNumber?: number;
  isLegal: boolean;
  extras: number;
  extraType: ExtraType | null;
  wicket: boolean;
  dismissalType: DismissalType | null;
  batsman: string;
  bowler: string;
  commentary: string;
  createdAt: string;
  replayed: boolean;
  scoreboard?: ScoreboardSummary;
}

export function formatBallEvent(event: MatchBallEvent, replayed = false): WsBallMessage {
  const { ball } = event;
  return {
    type: 'ball',
    seq: ball.seq,
    matchId: ball.matchId,
    inningsId: ball.inningsId,
    overNumber: ball.overNumber,
    ballNumber: ball.ballNumber,
    runs: ball.runs,
    inningsNumber: event.inningsNumber,
    isLegal: ball.isLegal,
    extras: ball.extras,
    extraType: ball.extraType,
    wicket: ball.wicket,
    dismissalType: ball.dismissalType,
    batsman: ball.batsman,
    bowler: ball.bowler,
    commentary: ball.commentary,
    createdAt: ball.createdAt.toISOString(),
    replayed,
    scoreboard: event.scoreboard,
  };
}

export function formatStoredBallMessage(
  ball: Ball,
  inningsNumber?: number,
  scoreboard?: ScoreboardSummary,
): WsBallMessage {
  return {
    type: 'ball',
    seq: ball.seq,
    matchId: ball.matchId,
    inningsId: ball.inningsId,
    overNumber: ball.overNumber,
    ballNumber: ball.ballNumber,
    runs: ball.runs,
    ...(inningsNumber !== undefined ? { inningsNumber } : {}),
    isLegal: ball.isLegal,
    extras: ball.extras,
    extraType: ball.extraType,
    wicket: ball.wicket,
    dismissalType: ball.dismissalType,
    batsman: ball.batsman,
    bowler: ball.bowler,
    commentary: ball.commentary,
    createdAt: ball.createdAt.toISOString(),
    replayed: true,
    ...(scoreboard ? { scoreboard } : {}),
  };
}
