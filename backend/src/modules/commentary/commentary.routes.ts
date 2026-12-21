import { Router } from 'express';
import { authenticateJWT, authorizeRoles } from '../../middleware/auth';
import { notImplemented } from '../../utils/notImplemented';

export const commentaryRouter = Router();

// Future ball-by-ball commentary routes (paired with WebSocket broadcasts later).
commentaryRouter.get('/:matchId', notImplemented('Match commentary'));
commentaryRouter.post(
  '/:matchId',
  authenticateJWT,
  authorizeRoles('ADMIN'),
  notImplemented('Publish commentary'),
);
