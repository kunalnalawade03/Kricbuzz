import { Router } from 'express';
import { authenticateJWT } from '../../middleware/auth';
import { notImplemented } from '../../utils/notImplemented';
import { askMatchController } from './ai.controller';

export const aiRouter = Router();

aiRouter.post('/ask/:id', askMatchController);

// Reserved future endpoints
aiRouter.post('/summary/:matchId', authenticateJWT, notImplemented('AI match summary'));
aiRouter.post('/insights/:matchId', authenticateJWT, notImplemented('AI match insights'));
