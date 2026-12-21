import { Router } from 'express';

export const healthRouter = Router();

// Returns exactly {"status":"ok"}
healthRouter.get('/', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});
