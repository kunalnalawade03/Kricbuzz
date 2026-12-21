import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  BCRYPT_SALT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  SIMULATOR_ENABLED: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  SIMULATOR_INTERVAL_MS: z.coerce.number().int().min(250).max(60000).default(2500),
  DEMO_MATCH_ID: z.string().trim().min(1).default('demo'),
  WS_HEARTBEAT_INTERVAL_MS: z.coerce.number().int().min(1000).max(120000).default(30000),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_MODEL: z.string().trim().min(1).default('gemini-3.5-flash-lite'),
  GEMINI_TIMEOUT_MS: z.coerce.number().int().min(500).max(30000).default(8000),
  AI_COMMENTARY_CONCURRENCY: z.coerce.number().int().min(1).max(10).default(2),
  AI_COMMENTARY_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  AI_COMMENTARY_ENABLED: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.flatten().fieldErrors;
  throw new Error(`Invalid environment configuration: ${JSON.stringify(details)}`);
}

export const env = {
  ...parsed.data,
  geminiConfigured: Boolean(parsed.data.GEMINI_API_KEY.trim()),
  aiCommentaryEnabled: parsed.data.AI_COMMENTARY_ENABLED ?? parsed.data.NODE_ENV !== 'test',
  simulatorEnabled: parsed.data.SIMULATOR_ENABLED ?? parsed.data.NODE_ENV !== 'test',
  corsOrigins: parsed.data.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
};
