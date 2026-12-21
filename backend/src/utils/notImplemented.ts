import type { Request, Response } from 'express';

export function notImplemented(feature: string) {
  return (req: Request, res: Response): void => {
    res.status(501).json({
      error: `${feature} endpoint is not implemented yet`,
      code: 'NOT_IMPLEMENTED',
      path: req.originalUrl,
    });
  };
}
