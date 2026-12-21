import { Router } from 'express';
import { authenticateJWT, authorizeRoles } from '../../middleware/auth';
import { notImplemented } from '../../utils/notImplemented';

export const teamsRouter = Router();

// Future teams and players routes.
teamsRouter.get('/', notImplemented('Teams list'));
teamsRouter.get('/:id', notImplemented('Team detail'));
teamsRouter.post('/', authenticateJWT, authorizeRoles('ADMIN'), notImplemented('Create team'));
