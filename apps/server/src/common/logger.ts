import type { LoggerService } from '@nestjs/common';

type Level = 'debug' | 'info' | 'warn' | 'error';
const ORDER: Record<Level | 'silent', number> = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

let threshold = ORDER.info;
let pretty = true;

export function configureLogger(opts: { level: Level | 'silent'; format: 'json' | 'pretty' }): void {
  threshold = ORDER[opts.level];
  pretty = opts.format === 'pretty';
}

function serializeError(err: unknown): Record<string, unknown> {
  if (err instanceof Error) return { name: err.name, message: err.message, stack: err.stack };
  return { message: String(err) };
}

function write(level: Level, scope: string, msg: string, fields?: Record<string, unknown>): void {
  if (ORDER[level] < threshold) return;
  const { err, ...rest } = fields ?? {};
  const time = new Date().toISOString();
  const error = err === undefined ? undefined : serializeError(err);
  const line = pretty
    ? `${time.slice(11, 23)} ${level.toUpperCase().padEnd(5)} [${scope}] ${msg}`
      + (Object.keys(rest).length > 0 ? ` ${JSON.stringify(rest)}` : '')
      + (error ? `\n${String(error['stack'] ?? error['message'])}` : '')
    : JSON.stringify({ time, level, scope, msg, ...rest, ...(error ? { error } : {}) });
  (level === 'error' || level === 'warn' ? process.stderr : process.stdout).write(`${line}\n`);
}

export interface Log {
  debug(msg: string, fields?: Record<string, unknown>): void;
  info(msg: string, fields?: Record<string, unknown>): void;
  warn(msg: string, fields?: Record<string, unknown>): void;
  error(msg: string, fields?: Record<string, unknown>): void;
}

/** Structured logger: one JSON object per line in production. Never pass tokens, passwords or roles of a live match. */
export function createLog(scope: string): Log {
  return {
    debug: (msg, fields) => write('debug', scope, msg, fields),
    info: (msg, fields) => write('info', scope, msg, fields),
    warn: (msg, fields) => write('warn', scope, msg, fields),
    error: (msg, fields) => write('error', scope, msg, fields),
  };
}

/** Routes Nest's own messages through the same output. */
export class NestLogBridge implements LoggerService {
  private emit(level: Level, message: unknown, params: unknown[]): void {
    const context = params.length > 0 && typeof params[params.length - 1] === 'string' ? String(params[params.length - 1]) : 'nest';
    const stack = params.length > 1 && typeof params[0] === 'string' ? { stack: params[0] } : undefined;
    write(level, context.slice(0, 60), message instanceof Error ? message.message : String(message), stack);
  }
  log(message: unknown, ...p: unknown[]): void {
    this.emit('debug', message, p); // route tables and module init are noise
  }
  error(message: unknown, ...p: unknown[]): void {
    this.emit('error', message, p);
  }
  warn(message: unknown, ...p: unknown[]): void {
    this.emit('warn', message, p);
  }
  debug(message: unknown, ...p: unknown[]): void {
    this.emit('debug', message, p);
  }
}
