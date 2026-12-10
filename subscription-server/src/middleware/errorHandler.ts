import { Request, Response, NextFunction } from 'express';

export class HttpError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, message: string, code = 'ERROR', details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    error: `Route not found: ${req.method} ${req.originalUrl}`,
    code: 'NOT_FOUND',
  });
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof HttpError) {
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }

  // Mongoose duplicate key error
  if (typeof err === 'object' && err !== null && 'code' in err && (err as any).code === 11000) {
    const keys = Object.keys((err as any).keyPattern || {});
    res.status(409).json({
      error: `Duplicate value for unique field(s): ${keys.join(', ') || 'unknown'}`,
      code: 'DUPLICATE_KEY',
    });
    return;
  }

  // Mongoose validation/cast errors
  if (typeof err === 'object' && err !== null && 'name' in err) {
    const name = (err as any).name;
    if (name === 'ValidationError' || name === 'CastError') {
      res.status(400).json({
        error: (err as Error).message,
        code: 'VALIDATION_ERROR',
      });
      return;
    }
  }

  const message = err instanceof Error ? err.message : 'Internal server error';
  console.error('[Error]', err);
  res.status(500).json({
    error: process.env.NODE_ENV === 'production' ? 'Internal server error' : message,
    code: 'INTERNAL_ERROR',
  });
}

