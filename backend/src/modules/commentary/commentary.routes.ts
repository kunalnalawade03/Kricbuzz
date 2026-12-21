import { Router } from 'express';
import { authenticateJWT, authorizeRoles } from '../../middleware/auth';
import { notImplemented } from '../../utils/notImplemented';

export const commentaryRouter = Router();

// Reserved legacy scaffold (live per-match AI commentary is served at GET /api/matches/:id/commentary).
commentaryRouter.get('/:matchId', notImplemented('Match commentary'));
commentaryRouter.post(
  '/:matchId',
  authenticateJWT,
  authorizeRoles('ADMIN'),
  notImplemented('Publish commentary'),
);
