import { Router } from 'express';
import { authenticateJWT, authorizeRoles } from '../../middleware/auth';
import { authRateLimiter } from '../../middleware/rateLimit';
import { validateBody } from '../../middleware/validate';
import {
  adminVerifyController,
  loginController,
  meController,
  signupController,
} from './auth.controller';
import { loginSchema, signupSchema } from './auth.schema';

export const authRouter = Router();

authRouter.post('/signup', authRateLimiter, validateBody(signupSchema), signupController);
authRouter.post('/login', authRateLimiter, validateBody(loginSchema), loginController);
authRouter.get('/me', authenticateJWT, meController);
authRouter.get('/admin/verify', authenticateJWT, authorizeRoles('ADMIN'), adminVerifyController);
