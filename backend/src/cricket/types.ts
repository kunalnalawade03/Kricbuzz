export type ExtraType = 'WIDE' | 'NO_BALL' | 'BYE' | 'LEG_BYE';

export type DismissalType = 'BOWLED' | 'CAUGHT' | 'LBW' | 'RUN_OUT' | 'STUMPED';

export interface DeliveryOutcome {
  /** Runs scored off the bat (0 for dot, wide, bye, leg-bye). */
  runs: number;
  /** Extra runs added (1+ for wide/no-ball/bye/leg-bye, 0 otherwise). */
  extras: number;
  extraType: ExtraType | null;
  /** Legal deliveries increment legalBalls; wides and no-balls do not. */
  isLegal: boolean;
  wicket: boolean;
  dismissalType: DismissalType | null;
  commentary: string;
}

export interface InningsState {
  totalRuns: number;
  wickets: number;
  legalBalls: number;
}

export interface StoredBallInput {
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
  createdAt?: Date;
}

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

export interface MatchBallEvent {
  matchId: string;
  inningsId: string;
  inningsNumber: number;
  ball: {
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
    createdAt: Date;
  };
  scoreboard: ScoreboardSummary;
}
