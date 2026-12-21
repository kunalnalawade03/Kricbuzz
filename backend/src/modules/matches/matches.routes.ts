import { Router } from 'express';
import { authenticateJWT, authorizeRoles } from '../../middleware/auth';
import { notImplemented } from '../../utils/notImplemented';
import {
  getMatchBallsController,
  getMatchByIdController,
  listMatchesController,
  simulateMatchController,
} from './matches.controller';

export const matchesRouter = Router();

// Implemented in Day 2
matchesRouter.get('/', listMatchesController);
matchesRouter.get('/:id', getMatchByIdController);
matchesRouter.get('/:id/balls', getMatchBallsController);
matchesRouter.post(
  '/:id/simulate',
  authenticateJWT,
  authorizeRoles('ADMIN'),
  simulateMatchController,
);

// Reserved for upcoming days (keep Day 1 auth protection intact)
matchesRouter.post('/', authenticateJWT, authorizeRoles('ADMIN'), notImplemented('Create match'));
matchesRouter.patch('/:id', authenticateJWT, authorizeRoles('ADMIN'), notImplemented('Update match'));
matchesRouter.delete('/:id', authenticateJWT, authorizeRoles('ADMIN'), notImplemented('Delete match'));
