import type { NextFunction, Request, Response } from 'express';
import { sendSuccess } from './response.js';

/** Wraps an async route: the result is sent as { success, data }; errors go to the error handler. */
export function handle(fn: (req: Request, res: Response) => Promise<unknown>) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await fn(req, res);
      if (!res.headersSent) sendSuccess(res, data);
    } catch (e) {
      next(e);
    }
  };
}
