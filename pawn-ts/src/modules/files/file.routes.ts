import { Router } from 'express';
import { existsSync } from 'node:fs';
import { getStorageDriver, resolveLocalPath, verifyLocalSignature } from '../../lib/storage.js';
import { AppError } from '../../shared/errors.js';

/**
 * Serves locally stored files only through short-lived signed links
 * (see getFileUrl). There is no public folder any more.
 * With the S3 driver, links point straight at S3 as presigned URLs and this route is unused.
 */
export const fileRouter = Router();

fileRouter.get(/^\/(.+)$/, (req, res, next) => {
  try {
    if (getStorageDriver() !== 'local') {
      throw new AppError(404, 'NOT_FOUND', 'File not found');
    }
    const key = decodeURIComponent((req.params as Record<string, string>)[0] ?? '');
    const exp = Number(req.query.exp);
    const sig = String(req.query.sig ?? '');
    if (!key || !verifyLocalSignature(key, exp, sig)) {
      throw new AppError(403, 'FILE_LINK_INVALID', 'File link is invalid or has expired');
    }
    const full = resolveLocalPath(key);
    if (!full || !existsSync(full)) {
      throw new AppError(404, 'NOT_FOUND', 'File not found');
    }
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'inline');
    res.sendFile(full);
  } catch (e) {
    next(e);
  }
});
