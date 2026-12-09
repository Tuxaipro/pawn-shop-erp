import type { Request, Response } from 'express';

const HEARTBEAT_MS = 25_000;

/**
 * Opens a Server-Sent-Events response: headers that stop proxies buffering it, a heartbeat,
 * and closing when the token expires (the browser reconnects with a new token or signs in again).
 * `onClose` runs once when the stream ends either way.
 */
export function openSse(req: Request, res: Response, tokenExp: number | undefined, onClose: () => void) {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  // no-transform: proxies and compression must not buffer or gzip the stream.
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // nginx: do not buffer
  res.flushHeaders();
  req.socket.setTimeout(0);
  req.socket.setNoDelay(true);

  const write = (chunk: string) => {
    if (!res.writableEnded) res.write(chunk);
  };
  write(`retry: 5000\n\n`);

  const heartbeat = setInterval(() => write(`: ping\n\n`), HEARTBEAT_MS);
  const expiry = tokenExp
    ? setTimeout(() => res.end(), Math.min(Math.max(0, tokenExp * 1000 - Date.now()), 2 ** 31 - 1))
    : null;

  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    if (expiry) clearTimeout(expiry);
    onClose();
  };
  req.on('close', cleanup);
  res.on('close', cleanup);

  /** Sends one `data:` message. */
  return (data: unknown) => write(`data: ${JSON.stringify(data)}\n\n`);
}
