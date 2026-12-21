import { Router } from 'express';
import { authenticateJWT, authorizeRoles } from '../../middleware/auth';
import { notImplemented } from '../../utils/notImplemented';

export const matchesRouter = Router();

// Future match management & live scorecard routes (no fake responses).
matchesRouter.get('/', notImplemented('Matches list'));
matchesRouter.get('/:id', notImplemented('Match detail'));
matchesRouter.post('/', authenticateJWT, authorizeRoles('ADMIN'), notImplemented('Create match'));
matchesRouter.patch('/:id', authenticateJWT, authorizeRoles('ADMIN'), notImplemented('Update match'));
matchesRouter.delete('/:id', authenticateJWT, authorizeRoles('ADMIN'), notImplemented('Delete match'));
