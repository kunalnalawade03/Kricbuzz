import type { DeliveryOutcome, DismissalType } from './types';

export interface BallGeneratorContext {
  batsman: string;
  bowler: string;
  /** Optional deterministic RNG in [0, 1) for tests. Defaults to Math.random. */
  rng?: () => number;
}

interface WeightedOutcome {
  weight: number;
  build: (ctx: BallGeneratorContext, rng: () => number) => DeliveryOutcome;
}

const STANDARD_DISMISSALS: Array<{ type: DismissalType; weight: number }> = [
  { type: 'CAUGHT', weight: 52 },
  { type: 'BOWLED', weight: 22 },
  { type: 'LBW', weight: 14 },
  { type: 'RUN_OUT', weight: 7 },
  { type: 'STUMPED', weight: 5 },
];

function pickWeighted<T extends { weight: number }>(items: T[], rng: () => number): T {
  const total = items.reduce((sum, item) => sum + item.weight, 0);
  let target = rng() * total;
  for (const item of items) {
    target -= item.weight;
    if (target <= 0) return item;
  }
  return items[items.length - 1];
}

function dismissalCommentary(type: DismissalType, batsman: string, bowler: string): string {
  switch (type) {
    case 'BOWLED':
      return `WICKET! ${bowler} shatters the stumps! ${batsman} is bowled.`;
    case 'CAUGHT':
      return `WICKET! ${batsman} skies it and is caught safely off ${bowler}!`;
    case 'LBW':
      return `WICKET! Big appeal from ${bowler} — umpire raises the finger! ${batsman} is out LBW.`;
    case 'RUN_OUT':
      return `WICKET! Direct hit! ${batsman} is caught short of the crease — run out!`;
    case 'STUMPED':
      return `WICKET! ${batsman} beaten in flight by ${bowler} and swiftly stumped!`;
  }
}

/**
 * Realistic T20 delivery distribution (weights sum to 100.0):
 * - Dot ball: 30%
 * - 1 run:    31%
 * - 2 runs:    8%
 * - 3 runs:    1%
 * - 4 runs:   12%
 * - 6 runs:    6%
 * - Wicket:    4.5%
 * - Wide:      3%
 * - No-ball:   1.5%
 * - Bye:       1.5%
 * - Leg bye:   1.5%
 */
export const DELIVERY_WEIGHTS: WeightedOutcome[] = [
  {
    weight: 30,
    build: ({ batsman, bowler }) => ({
      runs: 0,
      extras: 0,
      extraType: null,
      isLegal: true,
      wicket: false,
      dismissalType: null,
      commentary: `Dot ball. ${bowler} keeps it tight to ${batsman}.`,
    }),
  },
  {
    weight: 31,
    build: ({ batsman, bowler }) => ({
      runs: 1,
      extras: 0,
      extraType: null,
      isLegal: true,
      wicket: false,
      dismissalType: null,
      commentary: `${batsman} works ${bowler} away for a single.`,
    }),
  },
  {
    weight: 8,
    build: ({ batsman, bowler }) => ({
      runs: 2,
      extras: 0,
      extraType: null,
      isLegal: true,
      wicket: false,
      dismissalType: null,
      commentary: `Good running! ${batsman} takes two off ${bowler}.`,
    }),
  },
  {
    weight: 1,
    build: ({ batsman, bowler }) => ({
      runs: 3,
      extras: 0,
      extraType: null,
      isLegal: true,
      wicket: false,
      dismissalType: null,
      commentary: `Driven into the deep gap — ${batsman} rushes back for three off ${bowler}.`,
    }),
  },
  {
    weight: 12,
    build: ({ batsman, bowler }) => ({
      runs: 4,
      extras: 0,
      extraType: null,
      isLegal: true,
      wicket: false,
      dismissalType: null,
      commentary: `FOUR! Crisp stroke from ${batsman} racing past the boundary off ${bowler}.`,
    }),
  },
  {
    weight: 6,
    build: ({ batsman, bowler }) => ({
      runs: 6,
      extras: 0,
      extraType: null,
      isLegal: true,
      wicket: false,
      dismissalType: null,
      commentary: `SIX! ${batsman} launches ${bowler} high over the ropes!`,
    }),
  },
  {
    weight: 4.5,
    build: ({ batsman, bowler }, rng) => {
      const dismissal = pickWeighted(STANDARD_DISMISSALS, rng).type;
      return {
        runs: 0,
        extras: 0,
        extraType: null,
        isLegal: true,
        wicket: true,
        dismissalType: dismissal,
        commentary: dismissalCommentary(dismissal, batsman, bowler),
      };
    },
  },
  {
    weight: 3,
    build: ({ batsman, bowler }, rng) => {
      const roll = rng();
      const extras = roll < 0.85 ? 1 : roll < 0.96 ? 2 : 5;
      const wicketRoll = rng();
      const isStumped = wicketRoll < 0.03;
      if (isStumped) {
        return {
          runs: 0,
          extras: 1,
          extraType: 'WIDE',
          isLegal: false,
          wicket: true,
          dismissalType: 'STUMPED',
          commentary: `Wide and WICKET! ${batsman} steps out to ${bowler} and is stumped off the wide!`,
        };
      }
      return {
        runs: 0,
        extras,
        extraType: 'WIDE',
        isLegal: false,
        wicket: false,
        dismissalType: null,
        commentary:
          extras === 1
            ? `Wide ball from ${bowler}. Extra run added.`
            : `Wide ball from ${bowler}, ${extras} wide extras conceded!`,
      };
    },
  },
  {
    weight: 1.5,
    build: ({ batsman, bowler }, rng) => {
      const roll = rng();
      const batRuns = roll < 0.45 ? 0 : roll < 0.72 ? 1 : roll < 0.84 ? 2 : roll < 0.94 ? 4 : 6;
      return {
        runs: batRuns,
        extras: 1,
        extraType: 'NO_BALL',
        isLegal: false,
        wicket: false,
        dismissalType: null,
        commentary:
          batRuns === 0
            ? `No-ball! ${bowler} oversteps — 1 extra run and a free hit to come.`
            : `No-ball! ${batsman} hits ${batRuns} off ${bowler} plus 1 penalty run!`,
      };
    },
  },
  {
    weight: 1.5,
    build: ({ batsman, bowler }, rng) => {
      const roll = rng();
      const extras = roll < 0.7 ? 1 : roll < 0.9 ? 2 : 4;
      return {
        runs: 0,
        extras,
        extraType: 'BYE',
        isLegal: true,
        wicket: false,
        dismissalType: null,
        commentary:
          extras === 4
            ? `Four byes! Beats ${batsman} and the keeper off ${bowler}.`
            : `${extras} ${extras === 1 ? 'bye' : 'byes'} sneaked past the keeper off ${bowler}.`,
      };
    },
  },
  {
    weight: 1.5,
    build: ({ batsman, bowler }, rng) => {
      const roll = rng();
      const extras = roll < 0.72 ? 1 : roll < 0.92 ? 2 : 4;
      return {
        runs: 0,
        extras,
        extraType: 'LEG_BYE',
        isLegal: true,
        wicket: false,
        dismissalType: null,
        commentary:
          extras === 4
            ? `Four leg byes! Off ${batsman}'s pads to the fence off ${bowler}.`
            : `${extras} leg ${extras === 1 ? 'bye' : 'byes'} taken by ${batsman} off ${bowler}.`,
      };
    },
  },
];

export function generateDelivery(ctx: BallGeneratorContext): DeliveryOutcome {
  const rng = ctx.rng ?? Math.random;
  const chosen = pickWeighted(DELIVERY_WEIGHTS, rng);
  return chosen.build(ctx, rng);
}
