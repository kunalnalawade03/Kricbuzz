import type { DismissalType, ExtraType } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { matchEventPublisher } from '../../realtime/matchEventPublisher';
import {
  commentaryService,
  type BallCommentaryInput,
} from './commentaryService';
import { GeminiServiceError } from './geminiClient';

export interface CommentaryJob {
  ballId: string;
  matchId: string;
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
  battingTeam?: string;
  bowlingTeam?: string;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

function sanitizeErrorMessage(err: unknown): string {
  if (err instanceof GeminiServiceError) {
    return err.message;
  }
  return 'AI commentary generation failed';
}

/**
 * Bounded-concurrency asynchronous background queue for per-ball AI commentary.
 *
 * Design guarantees:
 * 1. `enqueue()` returns synchronously and NEVER blocks ball persistence or live WebSocket broadcast.
 * 2. Database uniqueness (`ballId` UNIQUE and `(matchId, seq)` UNIQUE) prevents duplicate commentary records.
 * 3. Transient provider errors retry with bounded exponential backoff.
 * 4. Failures are persisted honestly as `FAILED` with no fake hardcoded fallback claiming to be AI.
 */
class CommentaryQueue {
  private readonly pending: CommentaryJob[] = [];
  private readonly queuedBallIds = new Set<string>();
  private activeWorkers = 0;
  private idleResolvers: Array<() => void> = [];
  private enabledOverride: boolean | null = null;
  private retryBaseDelayMs = 250;
  private rateLimitCooldownUntil = 0;

  public setEnabledOverride(value: boolean | null): void {
    this.enabledOverride = value;
  }

  public setRetryBaseDelayMs(ms: number): void {
    this.retryBaseDelayMs = Math.max(0, ms);
  }

  public isEnabled(): boolean {
    return this.enabledOverride ?? env.aiCommentaryEnabled;
  }

  public getPendingCount(): number {
    return this.pending.length + this.activeWorkers;
  }

  public enqueue(job: CommentaryJob): void {
    if (!this.isEnabled()) {
      return;
    }
    if (this.queuedBallIds.has(job.ballId)) {
      return;
    }
    this.queuedBallIds.add(job.ballId);
    this.pending.push(job);

    // Schedule worker pump asynchronously so callers return immediately.
    queueMicrotask(() => {
      this.pump();
    });
  }

  public async waitForIdle(timeoutMs = 15_000): Promise<void> {
    if (this.pending.length === 0 && this.activeWorkers === 0) {
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.idleResolvers.indexOf(onIdle);
        if (idx !== -1) this.idleResolvers.splice(idx, 1);
        reject(new Error(`CommentaryQueue.waitForIdle timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      timer.unref?.();

      const onIdle = () => {
        clearTimeout(timer);
        resolve();
      };
      this.idleResolvers.push(onIdle);
    });
  }

  public clearPending(): void {
    this.pending.length = 0;
    this.queuedBallIds.clear();
  }

  private pump(): void {
    const maxConcurrency = env.AI_COMMENTARY_CONCURRENCY;
    while (this.activeWorkers < maxConcurrency && this.pending.length > 0) {
      const job = this.pending.shift()!;
      this.activeWorkers += 1;
      void this.processJob(job).finally(() => {
        this.activeWorkers -= 1;
        this.queuedBallIds.delete(job.ballId);
        if (this.pending.length > 0) {
          this.pump();
        } else if (this.activeWorkers === 0) {
          const resolvers = this.idleResolvers.splice(0, this.idleResolvers.length);
          for (const resolve of resolvers) resolve();
        }
      });
    }
  }

  private async processJob(job: CommentaryJob): Promise<void> {
    try {
      // Ensure a single PENDING record exists idempotently for this ball.
      const record = await prisma.commentary.upsert({
        where: { ballId: job.ballId },
        create: {
          ballId: job.ballId,
          matchId: job.matchId,
          seq: job.seq,
          status: 'PENDING',
          attempts: 0,
        },
        update: {},
      });

      // Never overwrite or regenerate already completed commentary.
      if (record.status === 'GENERATED' && record.text) {
        return;
      }

      const maxRetries = env.AI_COMMENTARY_MAX_RETRIES;
      let lastError: unknown = null;
      let generatedText: string | null = null;
      let attemptsUsed = record.attempts;

      const ballInput: BallCommentaryInput = {
        seq: job.seq,
        overNumber: job.overNumber,
        ballNumber: job.ballNumber,
        isLegal: job.isLegal,
        runs: job.runs,
        extras: job.extras,
        extraType: job.extraType,
        wicket: job.wicket,
        dismissalType: job.dismissalType,
        batsman: job.batsman,
        bowler: job.bowler,
        battingTeam: job.battingTeam,
        bowlingTeam: job.bowlingTeam,
      };

      // Honor global rate-limit cooldown so background commentary never starves interactive
      // Gemini requests (chat moderation & Ask the Match) during 429 quota windows.
      if (Date.now() < this.rateLimitCooldownUntil) {
        const msg = 'Gemini API rate limit cooldown active';
        await prisma.commentary.update({
          where: { ballId: job.ballId },
          data: {
            text: null,
            status: 'FAILED',
            attempts: record.attempts,
            errorMessage: msg,
          },
        });
        matchEventPublisher.publish({
          type: 'commentary',
          seq: job.seq,
          matchId: job.matchId,
          text: null,
          status: 'FAILED',
          error: msg,
        });
        return;
      }

      for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
        attemptsUsed += 1;
        try {
          generatedText = await commentaryService.generateBallCommentary(ballInput);
          lastError = null;
          break;
        } catch (err) {
          lastError = err;
          if (err instanceof GeminiServiceError && err.code === 'AI_RATE_LIMITED') {
            // Back off background commentary for 30s so user chat/ask calls can recover quota.
            this.rateLimitCooldownUntil = Date.now() + 30_000;
            break;
          }
          const retryable = err instanceof GeminiServiceError ? err.retryable : false;
          if (!retryable || attempt >= maxRetries) {
            break;
          }
          if (this.retryBaseDelayMs > 0) {
            await delay(this.retryBaseDelayMs * 2 ** attempt);
          }
        }
      }

      if (generatedText) {
        await prisma.commentary.update({
          where: { ballId: job.ballId },
          data: {
            text: generatedText,
            status: 'GENERATED',
            attempts: attemptsUsed,
            errorMessage: null,
            generatedAt: new Date(),
          },
        });

        matchEventPublisher.publish({
          type: 'commentary',
          seq: job.seq,
          matchId: job.matchId,
          text: generatedText,
          status: 'GENERATED',
        });
      } else {
        const errorMessage = sanitizeErrorMessage(lastError);
        await prisma.commentary.update({
          where: { ballId: job.ballId },
          data: {
            text: null,
            status: 'FAILED',
            attempts: attemptsUsed,
            errorMessage,
          },
        });

        matchEventPublisher.publish({
          type: 'commentary',
          seq: job.seq,
          matchId: job.matchId,
          text: null,
          status: 'FAILED',
          error: errorMessage,
        });
      }
    } catch (err) {
      // Never let a background commentary failure crash the server or stop simulation.
      if (env.NODE_ENV !== 'test') {
        console.error(`[Commentary:${job.matchId}#${job.seq}] Failed:`, sanitizeErrorMessage(err));
      }
    }
  }
}

export const commentaryQueue = new CommentaryQueue();
