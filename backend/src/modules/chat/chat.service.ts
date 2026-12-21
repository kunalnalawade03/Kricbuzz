import crypto from 'crypto';
import { prisma } from '../../config/prisma';
import { matchEventPublisher } from '../../realtime/matchEventPublisher';
import { AppError } from '../../utils/errors';
import { GeminiServiceError } from '../ai/geminiClient';
import { moderationService } from '../ai/moderationService';

export const CHAT_RATE_LIMIT_MAX_MESSAGES = 5;
export const CHAT_RATE_LIMIT_WINDOW_SECONDS = 10;

export interface ChatMessageDto {
  id: string;
  matchId: string;
  userId: string;
  user: string;
  text: string;
  createdAt: string;
}

/**
 * PostgreSQL-backed sliding-window rate limiter safe across concurrent requests
 * and multiple backend instances.
 *
 * Enforces EXACTLY 5 messages per user in 10 seconds across ALL matches.
 * Uses `pg_advisory_xact_lock(hashtextextended($userId, 0))` so simultaneous bursts
 * for the same user are serialized atomically at the database level.
 */
export async function checkAndRecordChatAttempt(
  userId: string,
  matchId: string,
): Promise<{ recentCount: number; retryAfterSeconds: number }> {
  return prisma.$transaction(async (tx) => {
    // Serialize concurrent attempts for this user across all backend instances.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))`;

    // Use PostgreSQL server clock (NOW()) as the single source of truth.
    const rows = await tx.$queryRaw<Array<{ cnt: bigint; oldest_ms: number | null }>>`
      SELECT
        COUNT(*)::bigint AS cnt,
        CASE
          WHEN COUNT(*) > 0
          THEN EXTRACT(EPOCH FROM (MIN("createdAt") + make_interval(secs => ${CHAT_RATE_LIMIT_WINDOW_SECONDS}) - NOW())) * 1000
          ELSE NULL
        END::double precision AS oldest_ms
      FROM "chat_attempts"
      WHERE "userId" = ${userId}
        AND "createdAt" > (NOW() - make_interval(secs => ${CHAT_RATE_LIMIT_WINDOW_SECONDS}))
    `;

    const recentCount = Number(rows[0]?.cnt ?? 0);
    if (recentCount >= CHAT_RATE_LIMIT_MAX_MESSAGES) {
      const waitMs = Math.max(1000, rows[0]?.oldest_ms ?? CHAT_RATE_LIMIT_WINDOW_SECONDS * 1000);
      const retryAfterSeconds = Math.ceil(waitMs / 1000);
      throw new AppError(
        429,
        `Rate limit exceeded: maximum ${CHAT_RATE_LIMIT_MAX_MESSAGES} messages per ${CHAT_RATE_LIMIT_WINDOW_SECONDS} seconds`,
        {
          code: 'RATE_LIMIT_EXCEEDED',
          details: { retryAfterSeconds },
        },
      );
    }

    await tx.$executeRaw`
      INSERT INTO "chat_attempts" ("id", "userId", "matchId", "createdAt")
      VALUES (${crypto.randomUUID()}, ${userId}, ${matchId}, NOW())
    `;

    // Best-effort cleanup of stale attempt rows older than 60s for this user.
    await tx.$executeRaw`
      DELETE FROM "chat_attempts"
      WHERE "userId" = ${userId}
        AND "createdAt" < (NOW() - INTERVAL '60 seconds')
    `;

    return { recentCount: recentCount + 1, retryAfterSeconds: 0 };
  });
}

export async function getChatMessagesForMatch(
  matchId: string,
  limit = 50,
): Promise<ChatMessageDto[]> {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true },
  });
  if (!match) {
    throw new AppError(404, `Match not found: ${matchId}`, { code: 'MATCH_NOT_FOUND' });
  }

  const safeLimit = Math.min(Math.max(1, limit), 100);
  const rows = await prisma.chatMessage.findMany({
    where: { matchId },
    orderBy: { createdAt: 'desc' },
    take: safeLimit,
    include: {
      user: {
        select: { id: true, name: true },
      },
    },
  });

  return rows.reverse().map((row) => ({
    id: row.id,
    matchId: row.matchId,
    userId: row.userId,
    user: row.user.name,
    text: row.text,
    createdAt: row.createdAt.toISOString(),
  }));
}

/**
 * Full server-side chat pipeline:
 * 1. Validate match exists (404).
 * 2. PostgreSQL-backed sliding-window rate limit (429; records attempt so rejected spam still counts).
 * 3. Server-side Gemini moderation (503 fail-closed on provider failure; 422 on abusive content).
 * 4. Persist accepted message in PostgreSQL transaction.
 * 5. Broadcast over WebSocket ONLY after moderation passes and DB transaction commits.
 */
export async function submitChatMessage(input: {
  matchId: string;
  userId: string;
  text: string;
}): Promise<ChatMessageDto> {
  const match = await prisma.match.findUnique({
    where: { id: input.matchId },
    select: { id: true },
  });
  if (!match) {
    throw new AppError(404, `Match not found: ${input.matchId}`, { code: 'MATCH_NOT_FOUND' });
  }

  // Record rate-limit attempt BEFORE calling moderation API so abusive bursts cannot flood Gemini.
  await checkAndRecordChatAttempt(input.userId, input.matchId);

  let moderation: { allowed: boolean; reason: string };
  try {
    moderation = await moderationService.moderateMessage(input.text);
  } catch (err) {
    if (err instanceof GeminiServiceError) {
      throw new AppError(503, 'Content moderation service is currently unavailable', {
        code: 'MODERATION_UNAVAILABLE',
      });
    }
    throw new AppError(503, 'Content moderation service is currently unavailable', {
      code: 'MODERATION_UNAVAILABLE',
    });
  }

  if (!moderation.allowed) {
    throw new AppError(422, 'Message rejected by content moderation', {
      code: 'MODERATION_REJECTED',
    });
  }

  const saved = await prisma.$transaction(async (tx) => {
    return tx.chatMessage.create({
      data: {
        matchId: input.matchId,
        userId: input.userId,
        text: input.text,
      },
      include: {
        user: {
          select: { id: true, name: true },
        },
      },
    });
  });

  const dto: ChatMessageDto = {
    id: saved.id,
    matchId: saved.matchId,
    userId: saved.userId,
    user: saved.user.name,
    text: saved.text,
    createdAt: saved.createdAt.toISOString(),
  };

  matchEventPublisher.publish({
    type: 'chat_message',
    matchId: dto.matchId,
    message: {
      id: dto.id,
      user: dto.user,
      userId: dto.userId,
      text: dto.text,
      createdAt: dto.createdAt,
    },
  });

  return dto;
}
