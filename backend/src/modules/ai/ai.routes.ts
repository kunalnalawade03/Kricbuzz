import { Router } from 'express';
import { authenticateJWT } from '../../middleware/auth';
import { notImplemented } from '../../utils/notImplemented';

export const aiRouter = Router();

// Future AI match summary, commentary assistant, and win-probability routes.
aiRouter.post('/summary/:matchId', authenticateJWT, notImplemented('AI match summary'));
aiRouter.post('/insights/:matchId', authenticateJWT, notImplemented('AI match insights'));
