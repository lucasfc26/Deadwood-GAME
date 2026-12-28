import {
  Catch, HttpException, type ArgumentsHost, type ExceptionFilter, type PipeTransform,
} from '@nestjs/common';
import type { ApiError } from '@deadwood/protocol';
import type { NextFunction, Request, Response } from 'express';
import type { z } from 'zod';
import { isOriginAllowed, type AppConfig } from './config.js';
import { randomToken } from './crypto.js';
import { AppError, INTERNAL_ERROR } from './errors.js';
import { createLog } from './logger.js';

const log = createLog('http');

export class ZodPipe<T extends z.ZodType> implements PipeTransform {
  constructor(private readonly schema: T) {}
  transform(value: unknown): z.output<T> {
    const parsed = this.schema.safeParse(value);
    if (parsed.success) return parsed.data;
    throw new AppError(400, 'error.invalid_payload', { field: parsed.error.issues[0]?.path.join('.') ?? '' });
  }
}

/** Every failure leaves as `{ error: Msg }`; stacks and driver messages never do. */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(err: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    if (res.headersSent) return;
    let status = 500;
    let body: ApiError = { error: INTERNAL_ERROR };
    if (err instanceof AppError) {
      status = err.status;
      body = { error: err.toMsg() };
    } else if (err instanceof HttpException) {
      status = err.getStatus();
      body = { error: { key: status === 404 ? 'error.not_found' : status < 500 ? 'error.bad_request' : 'error.internal' } };
    } else if (isBodyParserError(err)) {
      status = err.status;
      body = { error: { key: err.status === 413 ? 'error.payload_too_large' : 'error.bad_request' } };
    }
    if (status >= 500) log.error('unhandled request error', { err, reqId: res.getHeader('x-request-id') });
    res.status(status).json(body);
  }
}

function isBodyParserError(err: unknown): err is { status: number } {
  if (typeof err !== 'object' || err === null || !('status' in err) || !('type' in err)) return false;
  return typeof err.status === 'number' && err.status >= 400 && err.status < 500;
}

/** Access log. Paths only: query strings may carry launch tokens. */
export function requestLog(req: Request, res: Response, next: NextFunction): void {
  const started = performance.now();
  const reqId = randomToken(6);
  res.setHeader('x-request-id', reqId);
  const path = req.path;
  res.on('finish', () => {
    const level = res.statusCode >= 500 ? 'error' : path.startsWith('/api/health') ? 'debug' : 'info';
    log[level]('request', { reqId, method: req.method, path, status: res.statusCode, ms: Math.round(performance.now() - started) });
  });
  next();
}

/** CSRF defence in depth on top of SameSite=Lax: a write coming from a foreign page is refused. */
export function originGuard(config: AppConfig) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const safe = req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS';
    if (safe || isOriginAllowed(config, req.headers.origin)) return next();
    res.status(403).json({ error: { key: 'error.origin' } } satisfies ApiError);
  };
}
