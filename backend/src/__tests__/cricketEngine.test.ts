import { describe, expect, it } from 'vitest';
import { generateDelivery } from '../cricket/ballGenerator';
import {
  applyDeliveryToInnings,
  calculateRunRate,
  calculateScoreboardFromBalls,
  formatOvers,
  getNextDeliveryPosition,
  isInningsComplete,
} from '../cricket/scoreCalculator';
import type { DeliveryOutcome, InningsState, StoredBallInput } from '../cricket/types';

const emptyState: InningsState = { totalRuns: 0, wickets: 0, legalBalls: 0 };

function legalDelivery(runs: number, overrides?: Partial<DeliveryOutcome>): DeliveryOutcome {
  return {
    runs,
    extras: 0,
    extraType: null,
    isLegal: true,
    wicket: false,
    dismissalType: null,
    commentary: `${runs} run(s)`,
    ...overrides,
  };
}

describe('Cricket score calculator — individual delivery rules', () => {
  it('1. dot ball adds 0 runs and increments legalBalls', () => {
    const next = applyDeliveryToInnings(emptyState, legalDelivery(0));
    expect(next).toEqual({ totalRuns: 0, wickets: 0, legalBalls: 1 });
    expect(formatOvers(next.legalBalls)).toBe('0.1');
  });

  it('2. single run adds 1 run and increments legalBalls', () => {
    const next = applyDeliveryToInnings(emptyState, legalDelivery(1));
    expect(next).toEqual({ totalRuns: 1, wickets: 0, legalBalls: 1 });
  });

  it('3. double adds 2 runs and increments legalBalls', () => {
    const next = applyDeliveryToInnings(emptyState, legalDelivery(2));
    expect(next).toEqual({ totalRuns: 2, wickets: 0, legalBalls: 1 });
  });

  it('4. boundary four adds 4 runs and increments legalBalls', () => {
    const next = applyDeliveryToInnings(emptyState, legalDelivery(4));
    expect(next).toEqual({ totalRuns: 4, wickets: 0, legalBalls: 1 });
  });

  it('5. six adds 6 runs and increments legalBalls', () => {
    const next = applyDeliveryToInnings(emptyState, legalDelivery(6));
    expect(next).toEqual({ totalRuns: 6, wickets: 0, legalBalls: 1 });
  });

  it('6. wicket increments wickets and legalBalls on legal dismissal', () => {
    const next = applyDeliveryToInnings(
      emptyState,
      legalDelivery(0, { wicket: true, dismissalType: 'BOWLED' }),
    );
    expect(next).toEqual({ totalRuns: 0, wickets: 1, legalBalls: 1 });
  });

  it('7. wide adds extras and does NOT increment legalBalls', () => {
    const wide: DeliveryOutcome = {
      runs: 0,
      extras: 1,
      extraType: 'WIDE',
      isLegal: false,
      wicket: false,
      dismissalType: null,
      commentary: 'Wide ball',
    };
    const next = applyDeliveryToInnings(emptyState, wide);
    expect(next).toEqual({ totalRuns: 1, wickets: 0, legalBalls: 0 });
    expect(formatOvers(next.legalBalls)).toBe('0.0');

    expect(() =>
      applyDeliveryToInnings(emptyState, { ...wide, wicket: true, dismissalType: 'BOWLED' }),
    ).toThrow(/WIDE/);

    const stumpedOnWide = applyDeliveryToInnings(emptyState, {
      ...wide,
      wicket: true,
      dismissalType: 'STUMPED',
    });
    expect(stumpedOnWide).toEqual({ totalRuns: 1, wickets: 1, legalBalls: 0 });
  });

  it('8. no-ball adds penalty + bat runs and does NOT increment legalBalls', () => {
    const noBall: DeliveryOutcome = {
      runs: 4,
      extras: 1,
      extraType: 'NO_BALL',
      isLegal: false,
      wicket: false,
      dismissalType: null,
      commentary: 'No-ball four!',
    };
    const next = applyDeliveryToInnings(emptyState, noBall);
    expect(next).toEqual({ totalRuns: 5, wickets: 0, legalBalls: 0 });

    expect(() =>
      applyDeliveryToInnings(emptyState, { ...noBall, wicket: true, dismissalType: 'CAUGHT' }),
    ).toThrow(/NO_BALL/);
  });

  it('9. bye and leg-bye add extras and DO increment legalBalls', () => {
    const bye: DeliveryOutcome = {
      runs: 0,
      extras: 2,
      extraType: 'BYE',
      isLegal: true,
      wicket: false,
      dismissalType: null,
      commentary: '2 byes',
    };
    const legBye: DeliveryOutcome = {
      runs: 0,
      extras: 1,
      extraType: 'LEG_BYE',
      isLegal: true,
      wicket: false,
      dismissalType: null,
      commentary: '1 leg bye',
    };

    const afterBye = applyDeliveryToInnings(emptyState, bye);
    expect(afterBye).toEqual({ totalRuns: 2, wickets: 0, legalBalls: 1 });

    const afterLegBye = applyDeliveryToInnings(afterBye, legBye);
    expect(afterLegBye).toEqual({ totalRuns: 3, wickets: 0, legalBalls: 2 });
  });
});

describe('Cricket score calculator — overs, legal ball counting, run rate & scoreboard', () => {
  it('10 & 11. completes an over after exactly 6 legal balls despite wides and no-balls', () => {
    const deliveries: DeliveryOutcome[] = [
      legalDelivery(0),
      {
        runs: 0,
        extras: 1,
        extraType: 'WIDE',
        isLegal: false,
        wicket: false,
        dismissalType: null,
        commentary: 'Wide',
      },
      legalDelivery(4),
      {
        runs: 1,
        extras: 1,
        extraType: 'NO_BALL',
        isLegal: false,
        wicket: false,
        dismissalType: null,
        commentary: 'No-ball single',
      },
      legalDelivery(1),
      legalDelivery(6),
      {
        runs: 0,
        extras: 2,
        extraType: 'BYE',
        isLegal: true,
        wicket: false,
        dismissalType: null,
        commentary: '2 byes',
      },
      legalDelivery(0, { wicket: true, dismissalType: 'RUN_OUT' }),
    ];

    let state = emptyState;
    const storedBalls: StoredBallInput[] = [];

    deliveries.forEach((outcome, index) => {
      const pos = getNextDeliveryPosition(state.legalBalls);
      storedBalls.push({
        seq: index + 1,
        overNumber: pos.overNumber,
        ballNumber: pos.ballNumber,
        isLegal: outcome.isLegal,
        runs: outcome.runs,
        extras: outcome.extras,
        extraType: outcome.extraType,
        wicket: outcome.wicket,
        dismissalType: outcome.dismissalType,
        batsman: 'Rohit Sharma',
        bowler: 'Mitchell Starc',
        commentary: outcome.commentary,
      });
      state = applyDeliveryToInnings(state, outcome);
    });

    // 8 total deliveries (1 wide + 1 no-ball + 6 legal) = exactly 1.0 over, NOT 1.2!
    expect(storedBalls).toHaveLength(8);
    expect(state.legalBalls).toBe(6);
    expect(formatOvers(state.legalBalls)).toBe('1.0');
    expect(state.totalRuns).toBe(16); // 0+1+4+2+1+6+2+0
    expect(state.wickets).toBe(1);
    expect(getNextDeliveryPosition(state.legalBalls)).toEqual({ overNumber: 2, ballNumber: 1 });

    // Reconstruct directly from out-of-order ball input to verify sequence sorting.
    const scoreboard = calculateScoreboardFromBalls({
      inningsNumber: 1,
      battingTeam: 'India',
      bowlingTeam: 'Australia',
      balls: [...storedBalls].reverse(),
      isCompleted: false,
    });

    expect(scoreboard.runs).toBe(16);
    expect(scoreboard.wickets).toBe(1);
    expect(scoreboard.legalBalls).toBe(6);
    expect(scoreboard.overs).toBe('1.0');
    expect(scoreboard.runRate).toBe(16);
    expect(scoreboard.overByOver).toHaveLength(1);
    expect(scoreboard.overByOver[0].legalBalls).toBe(6);
    expect(scoreboard.overByOver[0].deliveries).toEqual([
      '0',
      'Wd',
      '4',
      'Nb+1',
      '1',
      '6',
      '2B',
      'W',
    ]);
    // Bowler should not be charged for 2 byes or credited with the run-out wicket.
    expect(scoreboard.overByOver[0].extras).toBe(4);
    expect(scoreboard.currentBowler.name).toBe('Josh Hazlewood');
  });

  it('12. calculates run rate from legal overs and handles zero legal balls', () => {
    expect(calculateRunRate(0, 0)).toBe(0);
    expect(calculateRunRate(5, 0)).toBe(0); // wides only before first legal ball
    expect(calculateRunRate(12, 6)).toBe(12);
    expect(calculateRunRate(15, 9)).toBe(10); // 15 runs in 1.3 overs (1.5) = 10.0
    expect(calculateRunRate(20, 14)).toBe(8.57); // 20 / (14/6) = 8.5714...
  });

  it('detects innings completion on 10 wickets, max overs, or target reached', () => {
    expect(isInningsComplete({ totalRuns: 100, wickets: 10, legalBalls: 60 }, 20)).toBe(true);
    expect(isInningsComplete({ totalRuns: 150, wickets: 4, legalBalls: 120 }, 20)).toBe(true);
    expect(isInningsComplete({ totalRuns: 141, wickets: 3, legalBalls: 90 }, 20, 141)).toBe(true);
    expect(isInningsComplete({ totalRuns: 140, wickets: 3, legalBalls: 90 }, 20, 141)).toBe(false);
  });
});

describe('Weighted ball generator', () => {
  it('generates realistic non-uniform cricket delivery outcomes', () => {
    const counts = { dot: 0, single: 0, boundary: 0, wicket: 0, extra: 0 };
    const total = 2000;

    for (let i = 0; i < total; i++) {
      const d = generateDelivery({ batsman: 'Virat Kohli', bowler: 'Pat Cummins' });
      if (d.extraType) counts.extra++;
      else if (d.wicket) counts.wicket++;
      else if (d.runs === 0) counts.dot++;
      else if (d.runs === 1) counts.single++;
      else if (d.runs === 4 || d.runs === 6) counts.boundary++;
    }

    // Dots and singles should be far more frequent than wickets and extras.
    expect(counts.dot + counts.single).toBeGreaterThan(total * 0.45);
    expect(counts.boundary).toBeGreaterThan(total * 0.08);
    expect(counts.wicket).toBeGreaterThan(0);
    expect(counts.wicket).toBeLessThan(total * 0.15);
    expect(counts.extra).toBeGreaterThan(0);
    expect(counts.extra).toBeLessThan(total * 0.2);
  });
});
