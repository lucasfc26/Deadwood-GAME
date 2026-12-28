import { z } from 'zod';

/**
 * Every setting comes from the environment and is validated once, at boot. Development runs with nothing set;
 * production refuses to start when something that matters is missing, instead of falling back silently.
 */
const flag = z.enum(['0', '1', 'true', 'false']).transform((v) => v === '1' || v === 'true');
const optional = <T extends z.ZodType>(schema: T) => z.preprocess((v) => (v === '' ? undefined : v), schema.optional());

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(0).max(65535).default(4100),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: optional(z.string().regex(/^postgres(ql)?:\/\//)),
  REDIS_URL: optional(z.string().regex(/^rediss?:\/\//)),
  /** Comma-separated origins allowed to open sockets and send state-changing requests. */
  ALLOWED_ORIGINS: optional(z.string()),
  /** Number of reverse proxies in front of the server whose X-Forwarded-For can be trusted. */
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  COOKIE_SECURE: optional(flag),
  SESSION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  ADMIN_TOKEN: optional(z.string().min(24, 'ADMIN_TOKEN needs at least 24 characters')),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'silent']).default('info'),
  LOG_FORMAT: optional(z.enum(['json', 'pretty'])),
  AUTH_RATE_MULTIPLIER: z.coerce.number().min(1).max(1000).default(1),
  MASELCORP_API_URL: optional(z.url()),
  MASELCORP_CLIENT_ID: optional(z.string()),
  MASELCORP_CLIENT_SECRET: optional(z.string()),
});

export interface PlatformConfig {
  apiUrl: string;
  clientId: string;
  clientSecret: string;
}
export interface AppConfig {
  env: 'development' | 'test' | 'production';
  isProduction: boolean;
  port: number;
  host: string;
  databaseUrl: string | null;
  redisUrl: string | null;
  allowedOrigins: string[];
  trustProxy: number;
  cookieSecure: boolean;
  sessionTtlSeconds: number;
  socketTokenTtlSeconds: number;
  adminToken: string | null;
  logLevel: 'debug' | 'info' | 'warn' | 'error' | 'silent';
  logFormat: 'json' | 'pretty';
  /** Load tests start many guests from one address; keep at 1 in production. */
  authRateMultiplier: number;
  platform: PlatformConfig | null;
}

/** DI token. */
export const CONFIG = Symbol('CONFIG');

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    // Names and reasons only: the values may be secrets.
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment: ${issues}`);
  }
  const e = parsed.data;
  const isProduction = e.NODE_ENV === 'production';
  if (isProduction) {
    const missing = (['DATABASE_URL', 'REDIS_URL', 'ALLOWED_ORIGINS'] as const).filter((k) => !e[k]);
    if (missing.length > 0) throw new Error(`Missing in production: ${missing.join(', ')}`);
  }
  const platformParts = [e.MASELCORP_API_URL, e.MASELCORP_CLIENT_ID, e.MASELCORP_CLIENT_SECRET];
  if (platformParts.some(Boolean) && !platformParts.every(Boolean)) {
    throw new Error('MASELCORP_API_URL, MASELCORP_CLIENT_ID and MASELCORP_CLIENT_SECRET must be set together');
  }
  return {
    env: e.NODE_ENV,
    isProduction,
    port: e.PORT,
    host: e.HOST,
    databaseUrl: e.DATABASE_URL ?? null,
    redisUrl: e.REDIS_URL ?? null,
    allowedOrigins: (e.ALLOWED_ORIGINS ?? '').split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean),
    trustProxy: e.TRUST_PROXY,
    cookieSecure: e.COOKIE_SECURE ?? isProduction,
    sessionTtlSeconds: e.SESSION_DAYS * 86_400,
    socketTokenTtlSeconds: 300,
    adminToken: e.ADMIN_TOKEN ?? null,
    logLevel: e.LOG_LEVEL,
    logFormat: e.LOG_FORMAT ?? (isProduction ? 'json' : 'pretty'),
    authRateMultiplier: e.AUTH_RATE_MULTIPLIER,
    platform: e.MASELCORP_API_URL && e.MASELCORP_CLIENT_ID && e.MASELCORP_CLIENT_SECRET
      ? { apiUrl: e.MASELCORP_API_URL.replace(/\/$/, ''), clientId: e.MASELCORP_CLIENT_ID, clientSecret: e.MASELCORP_CLIENT_SECRET }
      : null,
  };
}

/** Loopback and private LAN addresses, so friends on the same network can join a development server. */
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2})(:\d+)?$/;

/**
 * Browsers always send Origin on WebSocket handshakes and cross-site writes, so a missing one means a non-browser
 * client (bots, tests, curl), which could forge it anyway and still has to authenticate.
 */
export function isOriginAllowed(config: AppConfig, origin: string | undefined): boolean {
  if (!origin) return true;
  if (config.allowedOrigins.includes(origin)) return true;
  return !config.isProduction && LOCAL_ORIGIN.test(origin);
}
