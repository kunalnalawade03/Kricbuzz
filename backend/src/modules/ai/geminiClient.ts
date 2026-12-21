import { GoogleGenAI } from '@google/genai';
import { env } from '../../config/env';

export type GeminiErrorCode =
  | 'AI_NOT_CONFIGURED'
  | 'AI_TIMEOUT'
  | 'AI_RATE_LIMITED'
  | 'AI_PROVIDER_ERROR'
  | 'AI_INVALID_RESPONSE';

export class GeminiServiceError extends Error {
  public readonly code: GeminiErrorCode;
  public readonly retryable: boolean;

  constructor(code: GeminiErrorCode, message: string, retryable = false) {
    super(message);
    this.name = 'GeminiServiceError';
    this.code = code;
    this.retryable = retryable;
  }
}

export interface GenerateTextOptions {
  prompt: string;
  systemInstruction?: string;
  responseMimeType?: 'text/plain' | 'application/json';
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
}

export interface GeminiClient {
  isConfigured(): boolean;
  generateText(options: GenerateTextOptions): Promise<string>;
}

let cachedSdk: GoogleGenAI | null = null;
let cachedApiKey = '';

function getSdkInstance(): GoogleGenAI {
  const apiKey = env.GEMINI_API_KEY.trim();
  if (!apiKey) {
    throw new GeminiServiceError(
      'AI_NOT_CONFIGURED',
      'Gemini API key is not configured on the server',
      false,
    );
  }
  if (!cachedSdk || cachedApiKey !== apiKey) {
    cachedSdk = new GoogleGenAI({ apiKey });
    cachedApiKey = apiKey;
  }
  return cachedSdk;
}

function classifyProviderError(err: unknown): GeminiServiceError {
  if (err instanceof GeminiServiceError) {
    return err;
  }
  const message = err instanceof Error ? err.message : String(err);
  const lower = message.toLowerCase();

  if (lower.includes('429') || lower.includes('quota') || lower.includes('rate limit') || lower.includes('resource_exhausted')) {
    return new GeminiServiceError(
      'AI_RATE_LIMITED',
      'Gemini API rate limit or quota exceeded',
      true,
    );
  }
  if (lower.includes('timeout') || lower.includes('aborted') || lower.includes('timed out')) {
    return new GeminiServiceError('AI_TIMEOUT', 'Gemini API request timed out', true);
  }
  if (lower.includes('503') || lower.includes('500') || lower.includes('unavailable') || lower.includes('econnreset') || lower.includes('fetch failed')) {
    return new GeminiServiceError('AI_PROVIDER_ERROR', 'Gemini API temporarily unavailable', true);
  }
  // Never leak raw error strings that could echo request metadata or keys.
  return new GeminiServiceError('AI_PROVIDER_ERROR', 'Gemini API request failed', false);
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(new GeminiServiceError('AI_TIMEOUT', `Gemini API request timed out after ${timeoutMs}ms`, true));
        }, timeoutMs);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export class DefaultGeminiClient implements GeminiClient {
  public isConfigured(): boolean {
    return Boolean(env.GEMINI_API_KEY.trim());
  }

  public async generateText(options: GenerateTextOptions): Promise<string> {
    if (!this.isConfigured()) {
      throw new GeminiServiceError(
        'AI_NOT_CONFIGURED',
        'Gemini API key is not configured on the server',
        false,
      );
    }

    const timeoutMs = options.timeoutMs ?? env.GEMINI_TIMEOUT_MS;
    const ai = getSdkInstance();
    const controller = new AbortController();
    const abortTimer = setTimeout(() => {
      controller.abort(new Error(`Gemini API request timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    abortTimer.unref?.();

    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model: env.GEMINI_MODEL,
          contents: options.prompt,
          config: {
            abortSignal: controller.signal,
            ...(options.systemInstruction ? { systemInstruction: options.systemInstruction } : {}),
            ...(options.responseMimeType ? { responseMimeType: options.responseMimeType } : {}),
            ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
            ...(options.maxOutputTokens !== undefined
              ? { maxOutputTokens: options.maxOutputTokens }
              : {}),
          },
        }),
        timeoutMs,
      );

      const text = response.text;
      if (typeof text !== 'string' || !text.trim()) {
        throw new GeminiServiceError(
          'AI_INVALID_RESPONSE',
          'Gemini API returned an empty response',
          true,
        );
      }
      return text.trim();
    } catch (err) {
      throw classifyProviderError(err);
    } finally {
      clearTimeout(abortTimer);
    }
  }
}

export const defaultGeminiClient: GeminiClient = new DefaultGeminiClient();
