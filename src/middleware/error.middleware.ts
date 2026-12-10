import { NextFunction, Request, Response } from 'express';

export function jsonSyntaxErrorMiddleware(
  err: unknown,
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  if (err instanceof SyntaxError && 'status' in err && (err as { status: number }).status === 400) {
    res.status(400).json({ error: 'MALFORMED_JSON' });
    return;
  }
  next(err);
}

export function globalErrorMiddleware(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  console.error('[NightWatch] Unhandled error:', err);
  if (!res.headersSent) {
    res.status(500).json({ error: 'INTERNAL_ERROR' });
  }
}
