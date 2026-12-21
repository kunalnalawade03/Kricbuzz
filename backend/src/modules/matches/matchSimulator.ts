import { EventEmitter } from 'events';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { generateDelivery } from '../../cricket/ballGenerator';
import {
  applyDeliveryToInnings,
  calculateScoreboardFromBalls,
  getNextDeliveryActors,
  getNextDeliveryPosition,
  isInningsComplete,
} from '../../cricket/scoreCalculator';
import type { DeliveryOutcome, MatchBallEvent } from '../../cricket/types';
import { matchEventPublisher } from '../../realtime/matchEventPublisher';
import { AppError } from '../../utils/errors';
import { commentaryQueue } from '../ai/commentaryQueue';
import { inningsSummaryService } from '../ai/inningsSummaryService';
import { createBallRecord, getBallsForInnings, getLastSequenceNumber } from './ballService';
import { createInnings, getActiveInnings, updateInningsTotals } from './inningsService';
import { ensureDemoMatch } from './matchService';
import {
  lockPredictionsForOverInTx,
  lockRemainingPredictionsForInningsInTx,
  settleOverPredictions,
} from '../predictions/predictionService';

interface ActiveMatchMemoryState {
  lastSeq: number;
  inningsNumber: number;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  striker: string;
  nonStriker: string;
  bowler: string;
}

interface SimulatorEntry {
  timer: NodeJS.Timeout;
  intervalMs: number;
  startedAt: Date;
}

/**
 * Day 3 WebSocket integration point:
 * Subscribe via `matchSimulator.on('ball', (event: MatchBallEvent) => { ... })`.
 * No WebSocket server is attached in Day 2.
 */
class MatchSimulator extends EventEmitter {
  private readonly loops = new Map<string, SimulatorEntry>();
  private readonly inFlight = new Set<string>();
  private readonly memoryState = new Map<string, ActiveMatchMemoryState>();

  public isRunning(matchId: string): boolean {
    return this.loops.has(matchId);
  }

  public getStatus(matchId: string) {
    const entry = this.loops.get(matchId);
    const state = this.memoryState.get(matchId) ?? null;
    return {
      matchId,
      running: Boolean(entry),
      intervalMs: entry?.intervalMs ?? null,
      startedAt: entry?.startedAt ?? null,
      state,
    };
  }

  /**
   * Simulates and persists a single delivery atomically in PostgreSQL.
   * Uses an in-flight guard and database unique constraint (matchId, seq)
   * so duplicate sequence numbers can never be created.
   */
  public async simulateNextBall(
    matchId: string,
    options?: {
      /** Optional fixed delivery outcome for deterministic tests. */
      forcedOutcome?: DeliveryOutcome;
      /** Optional custom RNG for deterministic tests. */
      rng?: () => number;
      /** Keep demo matches cycling indefinitely through new innings pairs. */
      continuous?: boolean;
    },
  ): Promise<MatchBallEvent> {
    if (this.inFlight.has(matchId)) {
      throw new AppError(409, `A delivery simulation is already in progress for match ${matchId}`, {
        code: 'SIMULATION_IN_PROGRESS',
      });
    }

    this.inFlight.add(matchId);
    try {
      const continuous = options?.continuous ?? matchId === env.DEMO_MATCH_ID;

      const txResult = await prisma.$transaction(async (tx) => {
        const match = await tx.match.findUnique({ where: { id: matchId } });
        if (!match) {
          throw new AppError(404, `Match not found: ${matchId}`, { code: 'MATCH_NOT_FOUND' });
        }

        let innings = await getActiveInnings(match.id, match.currentInnings, tx);
        if (!innings) {
          innings = await createInnings(
            {
              matchId: match.id,
              inningsNumber: match.currentInnings,
              battingTeam: match.currentInnings % 2 === 1 ? match.teamA : match.teamB,
              bowlingTeam: match.currentInnings % 2 === 1 ? match.teamB : match.teamA,
            },
            tx,
          );
        }

        // Row-level lock serializes prediction submission against starting a new over.
        await tx.$queryRaw`SELECT "id" FROM "innings" WHERE "id" = ${innings.id} FOR UPDATE`;
        innings = (await tx.innings.findUnique({ where: { id: innings.id } })) ?? innings;

        let target: number | null = null;
        if (innings.inningsNumber % 2 === 0) {
          const prevInnings = await tx.innings.findUnique({
            where: {
              matchId_inningsNumber: {
                matchId: match.id,
                inningsNumber: innings.inningsNumber - 1,
              },
            },
            select: { totalRuns: true },
          });
          target = prevInnings ? prevInnings.totalRuns + 1 : null;
        }

        // If the current innings already completed, advance to the next innings.
        if (
          innings.isCompleted ||
          isInningsComplete(
            {
              totalRuns: innings.totalRuns,
              wickets: innings.wickets,
              legalBalls: innings.legalBalls,
            },
            match.overs,
            target,
          )
        ) {
          if (!innings.isCompleted) {
            await updateInningsTotals(
              innings.id,
              {
                totalRuns: innings.totalRuns,
                wickets: innings.wickets,
                legalBalls: innings.legalBalls,
                isCompleted: true,
              },
              tx,
            );
          }

          if (!continuous && innings.inningsNumber >= 2) {
            await tx.match.update({
              where: { id: match.id },
              data: { status: 'COMPLETED' },
            });
            throw new AppError(409, `Match ${match.id} has already completed`, {
              code: 'MATCH_COMPLETED',
            });
          }

          const nextInningsNumber = innings.inningsNumber + 1;
          const nextBattingTeam = nextInningsNumber % 2 === 1 ? match.teamA : match.teamB;
          const nextBowlingTeam = nextInningsNumber % 2 === 1 ? match.teamB : match.teamA;

          innings = await createInnings(
            {
              matchId: match.id,
              inningsNumber: nextInningsNumber,
              battingTeam: nextBattingTeam,
              bowlingTeam: nextBowlingTeam,
            },
            tx,
          );

          await tx.match.update({
            where: { id: match.id },
            data: { currentInnings: nextInningsNumber, status: 'LIVE' },
          });

          target = null;
        } else if (match.status !== 'LIVE') {
          await tx.match.update({
            where: { id: match.id },
            data: { status: 'LIVE' },
          });
        }

        const existingBalls = await getBallsForInnings(innings.id, tx);
        const lastSeq = await getLastSequenceNumber(match.id, tx);
        const nextSeq = lastSeq + 1;

        const { striker, bowler } = getNextDeliveryActors({
          battingTeam: innings.battingTeam,
          bowlingTeam: innings.bowlingTeam,
          balls: existingBalls,
        });

        const position = getNextDeliveryPosition(innings.legalBalls);
        const isFirstBallOfOver = !existingBalls.some((b) => b.overNumber === position.overNumber);

        const outcome =
          options?.forcedOutcome ??
          generateDelivery({ batsman: striker, bowler, rng: options?.rng });

        const updatedState = applyDeliveryToInnings(
          {
            totalRuns: innings.totalRuns,
            wickets: innings.wickets,
            legalBalls: innings.legalBalls,
          },
          outcome,
        );

        const completedNow = isInningsComplete(updatedState, match.overs, target);

        const ball = await createBallRecord(
          {
            matchId: match.id,
            inningsId: innings.id,
            seq: nextSeq,
            overNumber: position.overNumber,
            ballNumber: position.ballNumber,
            batsman: striker,
            bowler,
            outcome,
          },
          tx,
        );

        // Lock OPEN predictions atomically inside the transaction when the over starts.
        const lockedCount = isFirstBallOfOver
          ? await lockPredictionsForOverInTx(tx, match.id, innings.inningsNumber, ball.overNumber)
          : 0;

        if (completedNow) {
          await lockRemainingPredictionsForInningsInTx(tx, match.id, innings.inningsNumber);
        }

        await updateInningsTotals(
          innings.id,
          {
            totalRuns: updatedState.totalRuns,
            wickets: updatedState.wickets,
            legalBalls: updatedState.legalBalls,
            isCompleted: completedNow,
          },
          tx,
        );

        // If a non-continuous match finishes its 2nd innings, mark match COMPLETED.
        if (completedNow && !continuous && innings.inningsNumber >= 2) {
          await tx.match.update({
            where: { id: match.id },
            data: { status: 'COMPLETED' },
          });
        }

        const allInningsBalls = [...existingBalls, ball];
        const scoreboard = calculateScoreboardFromBalls({
          inningsNumber: innings.inningsNumber,
          battingTeam: innings.battingTeam,
          bowlingTeam: innings.bowlingTeam,
          balls: allInningsBalls,
          isCompleted: completedNow,
          target,
        });

        const nextEvent: MatchBallEvent = {
          matchId: match.id,
          inningsId: innings.id,
          inningsNumber: innings.inningsNumber,
          ball: {
            id: ball.id,
            matchId: ball.matchId,
            inningsId: ball.inningsId,
            seq: ball.seq,
            overNumber: ball.overNumber,
            ballNumber: ball.ballNumber,
            isLegal: ball.isLegal,
            runs: ball.runs,
            extras: ball.extras,
            extraType: ball.extraType,
            wicket: ball.wicket,
            dismissalType: ball.dismissalType,
            batsman: ball.batsman,
            bowler: ball.bowler,
            commentary: ball.commentary,
            createdAt: ball.createdAt,
          },
          scoreboard,
        };

        return {
          event: nextEvent,
          lockedCount,
          battingTeam: innings.battingTeam,
          bowlingTeam: innings.bowlingTeam,
        };
      });

      const { event } = txResult;

      // Keep in-memory state synced with committed database state.
      this.memoryState.set(matchId, {
        lastSeq: event.ball.seq,
        inningsNumber: event.inningsNumber,
        totalRuns: event.scoreboard.runs,
        wickets: event.scoreboard.wickets,
        legalBalls: event.scoreboard.legalBalls,
        striker: event.scoreboard.currentBatsmen.striker.name,
        nonStriker: event.scoreboard.currentBatsmen.nonStriker.name,
        bowler: event.scoreboard.currentBowler.name,
      });

      // Expose committed ball event immediately for WebSocket broadcasting (NEVER wait for AI or settlement).
      this.emit('ball', event);

      if (txResult.lockedCount > 0) {
        matchEventPublisher.publish({
          type: 'prediction_locked',
          matchId: event.matchId,
          innings: event.inningsNumber,
          over: event.ball.overNumber,
          lockedCount: txResult.lockedCount,
        });
      }

      // Enqueue non-blocking async AI commentary generation.
      commentaryQueue.enqueue({
        ballId: event.ball.id,
        matchId: event.matchId,
        seq: event.ball.seq,
        overNumber: event.ball.overNumber,
        ballNumber: event.ball.ballNumber,
        isLegal: event.ball.isLegal,
        runs: event.ball.runs,
        extras: event.ball.extras,
        extraType: event.ball.extraType,
        wicket: event.ball.wicket,
        dismissalType: event.ball.dismissalType,
        batsman: event.ball.batsman,
        bowler: event.ball.bowler,
        battingTeam: txResult.battingTeam,
        bowlingTeam: txResult.bowlingTeam,
      });

      // Settle completed (or early-ended) over AFTER live ball broadcast and commentary enqueue.
      // Awaiting inside try/catch ensures callers hitting GET /leaderboard immediately after
      // POST /simulate see settled scores deterministically, without ever failing the simulation.
      const legalBallsNow = event.scoreboard.legalBalls;
      const overJustCompleted = event.ball.isLegal && legalBallsNow > 0 && legalBallsNow % 6 === 0;
      const inningsCompletedNow = event.scoreboard.isCompleted;

      if (overJustCompleted || inningsCompletedNow) {
        try {
          await settleOverPredictions(
            event.matchId,
            event.inningsId,
            event.inningsNumber,
            event.ball.overNumber,
          );
        } catch (err) {
          console.error(
            `[Predictions:${event.matchId}] Auto-settlement failed for seq=${event.ball.seq}:`,
            err,
          );
        }
      }

      // Bonus B: generate 3-highlight AI innings summary asynchronously on innings completion.
      if (inningsCompletedNow) {
        void inningsSummaryService.generateForInnings(
          event.matchId,
          event.inningsId,
          event.inningsNumber,
        );
      }

      return event;
    } finally {
      this.inFlight.delete(matchId);
    }
  }

  /**
   * Starts the background simulator loop for a match.
   * Idempotent: never starts duplicate loops for the same matchId.
   */
  public start(matchId: string, intervalMs: number = env.SIMULATOR_INTERVAL_MS): boolean {
    if (this.loops.has(matchId)) {
      return false;
    }

    const timer = setInterval(() => {
      void this.simulateNextBall(matchId).catch((err: unknown) => {
        if (err instanceof AppError && err.code === 'SIMULATION_IN_PROGRESS') {
          return;
        }
        console.error(`[Simulator:${matchId}] Delivery generation error:`, err);
      });
    }, intervalMs);

    // Do not keep a Node process alive solely because of a background timer during shutdown.
    timer.unref?.();

    this.loops.set(matchId, {
      timer,
      intervalMs,
      startedAt: new Date(),
    });

    return true;
  }

  public stop(matchId: string): boolean {
    const entry = this.loops.get(matchId);
    if (!entry) return false;
    clearInterval(entry.timer);
    this.loops.delete(matchId);
    return true;
  }

  public stopAll(): void {
    for (const matchId of [...this.loops.keys()]) {
      this.stop(matchId);
    }
  }

  /**
   * Ensures the demo match exists and starts its simulator automatically on backend boot.
   * Generates an immediate first ball if the demo match has no balls yet.
   */
  public async startDemoSimulator(): Promise<void> {
    if (!env.simulatorEnabled) {
      return;
    }

    const match = await ensureDemoMatch(env.DEMO_MATCH_ID);
    const alreadyRunning = this.isRunning(match.id);
    if (alreadyRunning) {
      return;
    }

    const lastSeq = await getLastSequenceNumber(match.id);
    if (lastSeq === 0) {
      await this.simulateNextBall(match.id, { continuous: true }).catch((err) => {
        console.error('[Simulator:demo] Failed initial delivery:', err);
      });
    }

    const started = this.start(match.id, env.SIMULATOR_INTERVAL_MS);
    if (started) {
      console.log(
        `Match simulator started for "${match.id}" (every ${env.SIMULATOR_INTERVAL_MS}ms)`,
      );
    }
  }
}

export const matchSimulator = new MatchSimulator();
