export type MatchStatus = 'SCHEDULED' | 'LIVE' | 'COMPLETED' | 'ABANDONED';
export type ExtraType = 'WIDE' | 'NO_BALL' | 'BYE' | 'LEG_BYE';
export type DismissalType = 'BOWLED' | 'CAUGHT' | 'LBW' | 'RUN_OUT' | 'STUMPED';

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
