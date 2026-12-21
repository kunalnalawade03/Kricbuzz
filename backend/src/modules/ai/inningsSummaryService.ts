import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { matchEventPublisher } from '../../realtime/matchEventPublisher';
import {
  defaultGeminiClient,
  GeminiServiceError,
  type GeminiClient,
} from './geminiClient';
import { getVerifiedMatchStats } from './matchStatsService';

const summaryResponseSchema = z.object({
  highlights: z.array(z.string().trim().min(5).max(220)).length(3),
});

const INNINGS_SUMMARY_SYSTEM_INSTRUCTION = `You are a concise cricket analyst summarizing a completed innings.
Write EXACTLY THREE highlight bullet lines using ONLY the verified JSON statistics provided.

Required 3 highlights (in order):
1. Most important batting performance (name, exact runs, balls, boundaries if available).
2. Most important bowling performance (name, exact wickets, runs conceded, overs if available — or note honestly if no bowler-credited wickets fell).
3. Notable turning point or innings milestone (final score, overs, run rate, extras, or target set).

STRICT RULES:
- Copy ALL numbers and player names verbatim from verifiedInnings.
- NEVER invent events, records, or external cricket facts.
- Respond ONLY with strict JSON:
{"highlights": ["highlight 1", "highlight 2", "highlight 3"]}`;

export function parseInningsSummaryResponse(raw: string): string[] {
  let cleaned = raw.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(cleaned);
  } catch {
    throw new GeminiServiceError(
      'AI_INVALID_RESPONSE',
      'Innings summary provider returned malformed JSON',
      false,
    );
  }

  const validated = summaryResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new GeminiServiceError(
      'AI_INVALID_RESPONSE',
      'Innings summary must contain exactly 3 highlight strings',
      false,
    );
  }

  return validated.data.highlights;
}

export class InningsSummaryService {
  private client: GeminiClient;

  constructor(client: GeminiClient = defaultGeminiClient) {
    this.client = client;
  }

  public setClient(client: GeminiClient): void {
    this.client = client;
  }

  public resetClient(): void {
    this.client = defaultGeminiClient;
  }

  public async getSummariesForMatch(matchId: string) {
    return prisma.inningsSummary.findMany({
      where: { matchId },
      orderBy: { inningsNumber: 'desc' },
      select: {
        id: true,
        matchId: true,
        inningsId: true,
        inningsNumber: true,
        highlights: true,
        status: true,
        errorMessage: true,
        generatedAt: true,
      },
    });
  }

  /**
   * Generates and persists a 3-highlight AI summary for a completed innings.
   * Fully idempotent (unique on inningsId) and never throws into callers when enqueued async.
   */
  public async generateForInnings(
    matchId: string,
    inningsId: string,
    inningsNumber: number,
  ): Promise<void> {
    try {
      const existing = await prisma.inningsSummary.upsert({
        where: { inningsId },
        create: {
          matchId,
          inningsId,
          inningsNumber,
          highlights: [],
          status: 'PENDING',
        },
        update: {},
      });

      if (existing.status === 'GENERATED' && existing.highlights.length === 3) {
        return;
      }

      if (!this.client.isConfigured()) {
        const msg = 'Innings summary unavailable: GEMINI_API_KEY is not configured';
        await prisma.inningsSummary.update({
          where: { inningsId },
          data: { status: 'FAILED', errorMessage: msg, highlights: [] },
        });
        matchEventPublisher.publish({
          type: 'innings_summary',
          matchId,
          inningsNumber,
          highlights: [],
          status: 'FAILED',
          error: msg,
        });
        return;
      }

      const stats = await getVerifiedMatchStats(matchId);
      const inningsStats = stats.allInnings.find((i) => i.inningsNumber === inningsNumber);
      if (!inningsStats || inningsStats.legalBalls === 0 && inningsStats.totalRuns === 0) {
        return;
      }

      const verifiedInnings = {
        matchTitle: stats.title,
        inningsNumber: inningsStats.inningsNumber,
        battingTeam: inningsStats.battingTeam,
        bowlingTeam: inningsStats.bowlingTeam,
        totalRuns: inningsStats.totalRuns,
        wickets: inningsStats.wickets,
        overs: inningsStats.overs,
        runRate: inningsStats.runRate,
        target: inningsStats.target,
        extras: inningsStats.extras,
        topBatters: inningsStats.batters.slice(0, 3),
        topBowlers: inningsStats.bowlers.slice(0, 3),
        oversSummary: inningsStats.oversSummary.slice(-6),
      };

      const raw = await this.client.generateText({
        systemInstruction: INNINGS_SUMMARY_SYSTEM_INSTRUCTION,
        prompt: JSON.stringify({ verifiedInnings }),
        responseMimeType: 'application/json',
        temperature: 0.2,
        maxOutputTokens: 280,
      });

      const highlights = parseInningsSummaryResponse(raw);
      await prisma.inningsSummary.update({
        where: { inningsId },
        data: {
          highlights,
          status: 'GENERATED',
          errorMessage: null,
          generatedAt: new Date(),
        },
      });

      matchEventPublisher.publish({
        type: 'innings_summary',
        matchId,
        inningsNumber,
        highlights,
        status: 'GENERATED',
      });
    } catch (err) {
      const msg =
        err instanceof GeminiServiceError ? err.message : 'Failed to generate innings summary';
      await prisma.inningsSummary
        .update({
          where: { inningsId },
          data: { status: 'FAILED', errorMessage: msg },
        })
        .catch(() => {});
      matchEventPublisher.publish({
        type: 'innings_summary',
        matchId,
        inningsNumber,
        highlights: [],
        status: 'FAILED',
        error: msg,
      });
    }
  }
}

export const inningsSummaryService = new InningsSummaryService();
