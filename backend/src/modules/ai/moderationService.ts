import { z } from 'zod';
import {
  defaultGeminiClient,
  GeminiServiceError,
  type GeminiClient,
} from './geminiClient';

const moderationResponseSchema = z.object({
  allowed: z.boolean(),
  reason: z.string().max(240).optional().default(''),
});

export interface ModerationResult {
  allowed: boolean;
  reason: string;
}

const MODERATION_SYSTEM_INSTRUCTION = `You are a strict, accurate content moderation classifier for a live cricket fan chat room.
Evaluate ONLY whether the user message is safe to publish.

ALLOW:
- Normal cricket enthusiasm, banter, friendly rivalry, celebrating fours/sixes/wickets, criticizing tactics or shots without attacking people with slurs or abuse.
- Mild sports exclamations like "What a terrible shot!" or "Come on, bowl better!".

REJECT (allowed: false):
- Hate speech, slurs, racism, casteism, sexism, xenophobia, or dehumanizing language.
- Harassment, personal insults, abusive profanity, bullying, or death/violence threats.
- Sexual/explicit/NSFW content or harassment.
- Scams, phishing links, or blatant malicious spam.
- Self-harm encouragement.

Respond ONLY with strict JSON:
{"allowed": true, "reason": "short reason"}
or
{"allowed": false, "reason": "short reason"}`;

export function parseModerationResponse(raw: string): ModerationResult {
  let cleaned = raw.trim();
  // Strip markdown code fences if a model wraps JSON in them.
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(cleaned);
  } catch {
    throw new GeminiServiceError(
      'AI_INVALID_RESPONSE',
      'Moderation provider returned malformed JSON',
      false,
    );
  }

  const validated = moderationResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new GeminiServiceError(
      'AI_INVALID_RESPONSE',
      'Moderation provider returned invalid schema',
      false,
    );
  }

  return {
    allowed: validated.data.allowed,
    reason: validated.data.reason,
  };
}

export class ModerationService {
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

  /**
   * Moderates a single chat message server-side using Gemini.
   * Fails CLOSED (throws GeminiServiceError) if the API key is missing,
   * the request times out, or the provider returns malformed JSON.
   */
  public async moderateMessage(text: string): Promise<ModerationResult> {
    if (!this.client.isConfigured()) {
      throw new GeminiServiceError(
        'AI_NOT_CONFIGURED',
        'Content moderation service is not configured',
        false,
      );
    }

    const raw = await this.client.generateText({
      systemInstruction: MODERATION_SYSTEM_INSTRUCTION,
      prompt: `Classify this fan chat message:\n${JSON.stringify({ message: text })}`,
      responseMimeType: 'application/json',
      temperature: 0,
      maxOutputTokens: 120,
    });

    return parseModerationResponse(raw);
  }
}

export const moderationService = new ModerationService();
