import { prisma } from '../config/prisma';
import { formatStoredBallMessage, type WsBallMessage } from './events';

export const DEFAULT_REPLAY_PAGE_SIZE = 200;

export interface ReplayOptions {
  matchId: string;
  since: number;
  pageSize?: number;
  /** Optional upper bound (exclusive) for targeted gap catch-up. */
  beforeSeq?: number;
  /** Called for each ordered ball message. Returning false aborts replay cleanly. */
  onBall: (message: WsBallMessage) => boolean;
}

/**
 * Streams missed deliveries from PostgreSQL strictly after `since` in ascending `seq` order.
 * Paginates automatically so arbitrarily large replay backlogs stay memory-bounded.
 */
export async function replayBallsFromDb(options: ReplayOptions): Promise<number> {
  const pageSize = options.pageSize ?? DEFAULT_REPLAY_PAGE_SIZE;
  let cursor = options.since;
  let sentCount = 0;

  const inningsRows = await prisma.innings.findMany({
    where: { matchId: options.matchId },
    select: { id: true, inningsNumber: true },
  });
  const inningsNumberById = new Map(inningsRows.map((row) => [row.id, row.inningsNumber]));

  while (true) {
    const seqFilter =
      options.beforeSeq !== undefined
        ? { gt: cursor, lt: options.beforeSeq }
        : { gt: cursor };

    const rows = await prisma.ball.findMany({
      where: {
        matchId: options.matchId,
        seq: seqFilter,
      },
      orderBy: { seq: 'asc' },
      take: pageSize,
    });

    if (rows.length === 0) {
      break;
    }

    for (const ball of rows) {
      const inningsNumber = inningsNumberById.get(ball.inningsId);
      const message = formatStoredBallMessage(ball, inningsNumber);
      const shouldContinue = options.onBall(message);
      if (!shouldContinue) {
        return sentCount;
      }
      cursor = ball.seq;
      sentCount += 1;
    }

    if (rows.length < pageSize) {
      break;
    }
  }

  return sentCount;
}
