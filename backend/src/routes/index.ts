import { Router } from 'express';
import { aiRouter } from '../modules/ai/ai.routes';
import { authRouter } from '../modules/auth/auth.routes';
import { commentaryRouter } from '../modules/commentary/commentary.routes';
import { healthRouter } from '../modules/health/health.routes';
import { matchesRouter } from '../modules/matches/matches.routes';
import { predictionsRouter } from '../modules/predictions/predictions.routes';
import { teamsRouter } from '../modules/teams/teams.routes';
import { usersRouter } from '../modules/users/users.routes';

export const apiRouter = Router();

// Implemented in Day 1
apiRouter.use('/health', healthRouter);
apiRouter.use('/auth', authRouter);

// Route scaffolds reserved for upcoming days (return 501 Not Implemented)
apiRouter.use('/matches', matchesRouter);
apiRouter.use('/users', usersRouter);
apiRouter.use('/teams', teamsRouter);
apiRouter.use('/commentary', commentaryRouter);
apiRouter.use('/predictions', predictionsRouter);
apiRouter.use('/ai', aiRouter);
