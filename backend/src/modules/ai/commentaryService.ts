import type { DismissalType, ExtraType } from '@prisma/client';
import {
  defaultGeminiClient,
  GeminiServiceError,
  type GeminiClient,
} from './geminiClient';

export interface BallCommentaryInput {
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

const COMMENTARY_SYSTEM_INSTRUCTION = `You are a concise, energetic cricket commentator.
Write EXACTLY ONE short commentary sentence (maximum 18 words) describing ONLY the single delivery provided in JSON.

STRICT GROUNDING RULES:
- Use ONLY the facts in the delivery JSON (batsman, bowler, runs, extras, extraType, wicket, dismissalType, overNumber, ballNumber, battingTeam, bowlingTeam).
- NEVER invent match totals, team scores, batter career stats, wickets tally, player names, shot locations not implied, or events that did not happen.
- Do NOT include quotes, markdown, bullets, or multiple sentences.
- Return plain text on one single line.`;

export function sanitizeCommentaryLine(raw: string): string {
  const collapsed = raw
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .trim();

  if (!collapsed || collapsed.length < 4) {
    throw new GeminiServiceError(
      'AI_INVALID_RESPONSE',
      'Commentary response was empty or too short',
      false,
    );
  }

  // Enforce a safe single-line length cap without fabricating content.
  if (collapsed.length > 220) {
    return `${collapsed.slice(0, 217).trimEnd()}...`;
  }

  return collapsed;
}

export class CommentaryService {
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

  public isConfigured(): boolean {
    return this.client.isConfigured();
  }

  public async generateBallCommentary(ball: BallCommentaryInput): Promise<string> {
    if (!this.client.isConfigured()) {
      throw new GeminiServiceError(
        'AI_NOT_CONFIGURED',
        'AI commentary unavailable: GEMINI_API_KEY is not configured',
        false,
      );
    }

    const facts = {
      over: `${ball.overNumber - 1}.${ball.ballNumber}`,
      isLegalDelivery: ball.isLegal,
      batsman: ball.batsman,
      bowler: ball.bowler,
      batsmanRuns: ball.runs,
      extras: ball.extras,
      extraType: ball.extraType,
      wicket: ball.wicket,
      dismissalType: ball.dismissalType,
      ...(ball.battingTeam ? { battingTeam: ball.battingTeam } : {}),
      ...(ball.bowlingTeam ? { bowlingTeam: ball.bowlingTeam } : {}),
    };

    const raw = await this.client.generateText({
      systemInstruction: COMMENTARY_SYSTEM_INSTRUCTION,
      prompt: `Generate one short commentary line for this delivery:\n${JSON.stringify(facts)}`,
      responseMimeType: 'text/plain',
      temperature: 0.4,
      maxOutputTokens: 80,
    });

    return sanitizeCommentaryLine(raw);
  }
}

export const commentaryService = new CommentaryService();
