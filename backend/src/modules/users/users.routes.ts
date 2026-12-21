import { Router } from 'express';
import { authenticateJWT, authorizeRoles } from '../../middleware/auth';
import { notImplemented } from '../../utils/notImplemented';

export const usersRouter = Router();

// Admin-only user management routes reserved for future days.
usersRouter.use(authenticateJWT, authorizeRoles('ADMIN'));
usersRouter.get('/', notImplemented('Users list'));
usersRouter.get('/:id', notImplemented('User detail'));
usersRouter.patch('/:id/role', notImplemented('Update user role'));
