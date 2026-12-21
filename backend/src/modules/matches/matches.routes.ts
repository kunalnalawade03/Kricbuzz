import { Router } from 'express';
import { authenticateJWT, authorizeRoles } from '../../middleware/auth';
import { askMatchController } from '../ai/ai.controller';
import { inningsSummaryService } from '../ai/inningsSummaryService';
import { getChatMessagesController, postChatMessageController } from '../chat/chat.controller';
import {
  getLeaderboardController,
  getPredictionsController,
  submitPredictionController,
} from '../predictions/predictions.controller';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/errors';
import { notImplemented } from '../../utils/notImplemented';
import {
  getMatchBallsController,
  getMatchByIdController,
  listMatchesController,
  simulateMatchController,
} from './matches.controller';

export const matchesRouter = Router();

// Day 2 endpoints
matchesRouter.get('/', listMatchesController);
matchesRouter.get('/:id', getMatchByIdController);
matchesRouter.get('/:id/balls', getMatchBallsController);
matchesRouter.post(
  '/:id/simulate',
  authenticateJWT,
  authorizeRoles('ADMIN'),
  simulateMatchController,
);

// Day 4: Predictions & Leaderboard
matchesRouter.get('/:id/predictions', getPredictionsController);
matchesRouter.post('/:id/predictions', authenticateJWT, submitPredictionController);
matchesRouter.get('/:id/leaderboard', getLeaderboardController);

// Day 4: Fan Chat
matchesRouter.get('/:id/chat', getChatMessagesController);
matchesRouter.post('/:id/chat', authenticateJWT, postChatMessageController);

// Day 4: Ask the Match AI Assistant & AI Commentary history
matchesRouter.post('/:id/ask', askMatchController);
matchesRouter.get('/:id/commentary', async (req, res, next) => {
  try {
    const matchId = req.params.id;
    const match = await prisma.match.findUnique({
      where: { id: matchId },
      select: { id: true },
    });
    if (!match) {
      throw new AppError(404, `Match not found: ${matchId}`, { code: 'MATCH_NOT_FOUND' });
    }
    const commentaries = await prisma.commentary.findMany({
      where: { matchId },
      orderBy: { seq: 'desc' },
      take: 100,
    });
    res.status(200).json({ matchId, commentaries });
  } catch (err) {
    next(err);
  }
});
matchesRouter.get('/:id/summary', async (req, res, next) => {
  try {
    const matchId = req.params.id;
    const match = await prisma.match.findUnique({
      where: { id: matchId },
      select: { id: true },
    });
    if (!match) {
      throw new AppError(404, `Match not found: ${matchId}`, { code: 'MATCH_NOT_FOUND' });
    }
    const summaries = await inningsSummaryService.getSummariesForMatch(matchId);
    res.status(200).json({ matchId, summaries });
  } catch (err) {
    next(err);
  }
});

// Reserved for future days (keep Day 1 auth protection intact)
matchesRouter.post('/', authenticateJWT, authorizeRoles('ADMIN'), notImplemented('Create match'));
matchesRouter.patch('/:id', authenticateJWT, authorizeRoles('ADMIN'), notImplemented('Update match'));
matchesRouter.delete('/:id', authenticateJWT, authorizeRoles('ADMIN'), notImplemented('Delete match'));
