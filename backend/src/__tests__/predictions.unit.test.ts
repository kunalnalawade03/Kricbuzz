import { describe, expect, it } from 'vitest';
import {
  getBucketForRuns,
  getEligibleUpcomingOver,
  PREDICTION_BUCKETS,
  scorePredictionBucket,
} from '../modules/predictions/predictionRules';

describe('Prediction rules & scoring (unit)', () => {
  it('defines the exact required buckets', () => {
    expect(PREDICTION_BUCKETS).toEqual(['0-5', '6-10', '11+']);
  });

  it('maps exact bucket boundaries accurately', () => {
    expect(getBucketForRuns(0)).toBe('0-5');
    expect(getBucketForRuns(4)).toBe('0-5');
    expect(getBucketForRuns(5)).toBe('0-5');
    expect(getBucketForRuns(6)).toBe('6-10');
    expect(getBucketForRuns(8)).toBe('6-10');
    expect(getBucketForRuns(10)).toBe('6-10');
    expect(getBucketForRuns(11)).toBe('11+');
    expect(getBucketForRuns(14)).toBe('11+');
    expect(getBucketForRuns(36)).toBe('11+');
  });

  it('scores exact, adjacent, and incorrect buckets per spec examples', () => {
    // Actual 4 runs, predicted 0-5 -> 10
    expect(scorePredictionBucket('0-5', 4)).toEqual({
      actualBucket: '0-5',
      pointsAwarded: 10,
      isExact: true,
    });
    // Actual 8 runs, predicted 0-5 -> 3
    expect(scorePredictionBucket('0-5', 8)).toEqual({
      actualBucket: '6-10',
      pointsAwarded: 3,
      isExact: false,
    });
    // Actual 8 runs, predicted 6-10 -> 10
    expect(scorePredictionBucket('6-10', 8)).toEqual({
      actualBucket: '6-10',
      pointsAwarded: 10,
      isExact: true,
    });
    // Actual 14 runs, predicted 6-10 -> 3
    expect(scorePredictionBucket('6-10', 14)).toEqual({
      actualBucket: '11+',
      pointsAwarded: 3,
      isExact: false,
    });
    // Actual 14 runs, predicted 0-5 -> 0
    expect(scorePredictionBucket('0-5', 14)).toEqual({
      actualBucket: '11+',
      pointsAwarded: 0,
      isExact: false,
    });
    // Opposite direction: Actual 2 runs, predicted 11+ -> 0
    expect(scorePredictionBucket('11+', 2)).toEqual({
      actualBucket: '0-5',
      pointsAwarded: 0,
      isExact: false,
    });
  });

  it('computes the first eligible upcoming over accurately', () => {
    // Before first delivery of innings -> over 1 is eligible
    expect(
      getEligibleUpcomingOver({
        maxOvers: 20,
        legalBalls: 0,
        highestStartedOver: 0,
        isCompleted: false,
      }),
    ).toBe(1);

    // Wide on very first ball of over 1 (legalBalls still 0, highestStartedOver=1) -> over 1 locked, over 2 eligible
    expect(
      getEligibleUpcomingOver({
        maxOvers: 20,
        legalBalls: 0,
        highestStartedOver: 1,
        isCompleted: false,
      }),
    ).toBe(2);

    // During over 1 -> over 2 eligible
    expect(
      getEligibleUpcomingOver({
        maxOvers: 20,
        legalBalls: 3,
        highestStartedOver: 1,
        isCompleted: false,
      }),
    ).toBe(2);

    // Exactly at end of over 1 (6 legal balls, no ball of over 2 yet) -> over 2 still eligible
    expect(
      getEligibleUpcomingOver({
        maxOvers: 20,
        legalBalls: 6,
        highestStartedOver: 1,
        isCompleted: false,
      }),
    ).toBe(2);

    // Once over 2 starts -> over 3 eligible
    expect(
      getEligibleUpcomingOver({
        maxOvers: 20,
        legalBalls: 7,
        highestStartedOver: 2,
        isCompleted: false,
      }),
    ).toBe(3);

    // Final over started -> null
    expect(
      getEligibleUpcomingOver({
        maxOvers: 2,
        legalBalls: 7,
        highestStartedOver: 2,
        isCompleted: false,
      }),
    ).toBeNull();

    // Completed innings -> null
    expect(
      getEligibleUpcomingOver({
        maxOvers: 20,
        legalBalls: 10,
        highestStartedOver: 2,
        isCompleted: true,
      }),
    ).toBeNull();
  });
});
