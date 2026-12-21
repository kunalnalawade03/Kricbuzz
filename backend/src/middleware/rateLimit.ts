import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env';

// Protects signup/login from brute-force and credential stuffing attacks.
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.NODE_ENV === 'production' ? 20 : 100,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => env.NODE_ENV === 'test',
  message: {
    error: 'Too many authentication attempts. Please try again later.',
    code: 'RATE_LIMITED',
  },
});
