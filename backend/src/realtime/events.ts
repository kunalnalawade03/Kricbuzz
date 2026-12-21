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

export interface WsLeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  totalPoints: number;
  correctPredictions: number;
  totalPredictions: number;
  settledPredictions: number;
  accuracy: number;
}

export type WsMatchEventMessage =
  | {
      type: 'prediction_submitted';
      matchId: string;
      innings: number;
      over: number;
      predictionCount: number;
    }
  | {
      type: 'prediction_locked';
      matchId: string;
      innings: number;
      over: number;
      lockedCount: number;
    }
  | {
      type: 'prediction_settled';
      matchId: string;
      innings: number;
      over: number;
      actualRuns: number;
      actualBucket: '0-5' | '6-10' | '11+';
      settledCount: number;
    }
  | {
      type: 'leaderboard_update';
      matchId: string;
      leaderboard: WsLeaderboardEntry[];
    }
  | {
      type: 'chat_message';
      matchId: string;
      message: {
        id: string;
        user: string;
        userId: string;
        text: string;
        createdAt: string;
      };
    }
  | {
      type: 'commentary';
      seq: number;
      matchId: string;
      text: string | null;
      status: 'GENERATED' | 'FAILED';
      error?: string;
    }
  | {
      type: 'innings_summary';
      matchId: string;
      inningsNumber: number;
      highlights: string[];
      status: 'GENERATED' | 'FAILED';
      error?: string;
    };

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
