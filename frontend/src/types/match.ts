export type MatchStatus = 'SCHEDULED' | 'LIVE' | 'COMPLETED' | 'ABANDONED';
export type ExtraType = 'WIDE' | 'NO_BALL' | 'BYE' | 'LEG_BYE';
export type DismissalType = 'BOWLED' | 'CAUGHT' | 'LBW' | 'RUN_OUT' | 'STUMPED';
export type PredictionBucket = '0-5' | '6-10' | '11+';
export type PredictionStatus = 'OPEN' | 'LOCKED' | 'SETTLED';
export type CommentaryStatus = 'PENDING' | 'GENERATED' | 'FAILED';

export interface BatterStats {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
}

export interface BowlerStats {
  name: string;
  legalBalls: number;
  overs: string;
  runsConceded: number;
  wickets: number;
  economy: number;
}

export interface OverSummary {
  overNumber: number;
  runs: number;
  extras: number;
  wickets: number;
  legalBalls: number;
  deliveries: string[];
}

export interface ScoreboardSummary {
  inningsNumber: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  isCompleted: boolean;
  target: number | null;
  currentBatsmen: {
    striker: BatterStats;
    nonStriker: BatterStats;
  };
  currentBowler: BowlerStats;
  overByOver: OverSummary[];
}

export interface BallAiCommentary {
  text: string | null;
  status: CommentaryStatus;
  errorMessage?: string | null;
  generatedAt?: string | null;
}

export interface BallRecord {
  id: string;
  matchId: string;
  inningsId: string;
  seq: number;
  overNumber: number;
  ballNumber: number;
  isLegal: boolean;
  runs: number;
  extras: number;
  extraType: ExtraType | null;
  wicket: boolean;
  dismissalType: DismissalType | null;
  batsman: string;
  bowler: string;
  commentary: string;
  aiCommentary?: BallAiCommentary | null;
  createdAt: string;
}

export interface MatchSummaryItem {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  venue: string;
  scheduledAt: string;
  status: MatchStatus;
  oversLimit: number;
  currentInnings: number;
  totalDeliveries: number;
  scoreboard: ScoreboardSummary | null;
}

export interface InningsSummaryItem {
  id: string;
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
}

export interface MatchDetailResponse {
  match: {
    id: string;
    title: string;
    teamA: string;
    teamB: string;
    venue: string;
    scheduledAt: string;
    status: MatchStatus;
    oversLimit: number;
    currentInnings: number;
    lastSeq: number;
  };
  scoreboard: ScoreboardSummary | null;
  innings: InningsSummaryItem[];
  recentBalls: BallRecord[];
  simulator: {
    matchId: string;
    running: boolean;
    intervalMs: number | null;
  };
}

export interface PredictionRecord {
  id: string;
  userId: string;
  matchId: string;
  inningsNumber: number;
  overNumber: number;
  bucket: PredictionBucket;
  status: PredictionStatus;
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  pointsAwarded: number | null;
  createdAt: string;
  settledAt: string | null;
}

export interface PredictionContextResponse {
  matchId: string;
  currentInnings: number;
  oversLimit: number;
  eligibleOver: number | null;
  isOpen: boolean;
  predictions: PredictionRecord[];
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  totalPoints: number;
  correctPredictions: number;
  totalPredictions: number;
  settledPredictions: number;
  accuracy: number;
}

export interface ChatMessageItem {
  id: string;
  matchId?: string;
  userId: string;
  user: string;
  text: string;
  createdAt: string;
}

export interface CommentaryItem {
  seq: number;
  matchId: string;
  text: string | null;
  status: 'PENDING' | 'GENERATED' | 'FAILED';
  error?: string;
}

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
  replayed?: boolean;
  scoreboard?: ScoreboardSummary;
}

export interface InningsHighlightSummary {
  id?: string;
  matchId: string;
  inningsNumber: number;
  highlights: string[];
  status: CommentaryStatus;
  errorMessage?: string | null;
  generatedAt?: string | null;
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
      actualBucket: PredictionBucket;
      settledCount: number;
    }
  | {
      type: 'leaderboard_update';
      matchId: string;
      leaderboard: LeaderboardEntry[];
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
