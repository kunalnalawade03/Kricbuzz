import { Router } from 'express';
import { authenticateJWT } from '../../middleware/auth';
import { notImplemented } from '../../utils/notImplemented';

export const predictionsRouter = Router();

// Future fan prediction and poll routes.
predictionsRouter.get('/:matchId', notImplemented('Match predictions'));
predictionsRouter.post('/:matchId', authenticateJWT, notImplemented('Submit prediction'));
