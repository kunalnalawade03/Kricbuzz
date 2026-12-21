export const PREDICTION_BUCKETS = ['0-5', '6-10', '11+'] as const;

export type PredictionBucket = (typeof PREDICTION_BUCKETS)[number];

export const EXACT_BUCKET_POINTS = 10;
export const ADJACENT_BUCKET_POINTS = 3;
export const INCORRECT_BUCKET_POINTS = 0;

export function getBucketForRuns(totalOverRuns: number): PredictionBucket {
  if (totalOverRuns <= 5) return '0-5';
  if (totalOverRuns <= 10) return '6-10';
  return '11+';
}

export function getBucketIndex(bucket: PredictionBucket): number {
  return PREDICTION_BUCKETS.indexOf(bucket);
}

/**
 * Exact scoring rules:
 * - Exact bucket:    10 points
 * - Adjacent bucket:  3 points (0-5 <-> 6-10, 6-10 <-> 11+)
 * - Opposite bucket:  0 points (0-5 <-> 11+)
 */
export function scorePredictionBucket(
  predicted: PredictionBucket,
  actualRuns: number,
): { actualBucket: PredictionBucket; pointsAwarded: number; isExact: boolean } {
  const actualBucket = getBucketForRuns(actualRuns);
  const distance = Math.abs(getBucketIndex(predicted) - getBucketIndex(actualBucket));

  if (distance === 0) {
    return { actualBucket, pointsAwarded: EXACT_BUCKET_POINTS, isExact: true };
  }
  if (distance === 1) {
    return { actualBucket, pointsAwarded: ADJACENT_BUCKET_POINTS, isExact: false };
  }
  return { actualBucket, pointsAwarded: INCORRECT_BUCKET_POINTS, isExact: false };
}

/**
 * Computes the first eligible upcoming over that has NOT started yet.
 * - Before the first delivery of an innings (0 legal balls, no deliveries): over 1.
 * - Once any delivery of over k is recorded (even an illegal wide/no-ball): over k is locked,
 *   so the first eligible over is k + 1.
 * - Returns null when the innings is completed or all scheduled overs have started.
 */
export function getEligibleUpcomingOver(params: {
  maxOvers: number;
  legalBalls: number;
  highestStartedOver: number;
  isCompleted: boolean;
}): number | null {
  if (params.isCompleted) return null;
  const fromLegalBalls = Math.floor(Math.max(0, params.legalBalls) / 6) + 1;
  // If any delivery (including wide/no-ball) exists in over `highestStartedOver`, that over has started.
  const firstNotStarted =
    params.highestStartedOver >= fromLegalBalls
      ? params.highestStartedOver + 1
      : fromLegalBalls;

  if (firstNotStarted > params.maxOvers) {
    return null;
  }
  return firstNotStarted;
}
