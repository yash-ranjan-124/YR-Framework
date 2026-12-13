import { DEFAULTS, LEVELS, PROVIDERS } from '../constants/index.js';

export type Config = Readonly<{
  host: string;
  port: number;
  bodyBytes: number;
  timeoutMs: number;
  logLevel: (typeof LEVELS)[number];
  metrics: boolean;
  aiProvider: (typeof PROVIDERS)[number];
  aiModel: string;
}>;
export type Env = Readonly<Record<string, string | undefined>>;

function integer(key: string, value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max)
    throw new Error(`Invalid ${key}`);
  return value;
}

export function configure(overrides: Partial<Config> = {}): Config {
  const c = { ...DEFAULTS, ...overrides };
  integer('port', c.port, 0, 65535);
  integer('bodyBytes', c.bodyBytes, 1, 64 * 1024 * 1024);
  integer('timeoutMs', c.timeoutMs, 1, 2 ** 31 - 1);
  if (
    !LEVELS.includes(c.logLevel) ||
    typeof c.metrics !== 'boolean' ||
    typeof c.host !== 'string' ||
    !c.host.trim() ||
    !PROVIDERS.includes(c.aiProvider) ||
    typeof c.aiModel !== 'string'
  )
    throw new Error('Invalid YR configuration');
  return Object.freeze(c);
}

export function loadConfig(env: Env = process.env): Config {
  const number = (key: string, fallback: number) => {
    const value = env[key];
    if (value === undefined) return fallback;
    if (!/^\d+$/.test(value)) throw new Error(`Invalid ${key}`);
    return Number(value);
  };
  if (!['true', 'false'].includes(env.YR_METRICS ?? 'false')) throw new Error('Invalid YR_METRICS');
  return configure({
    host: env.HOST ?? DEFAULTS.host,
    port: number('PORT', DEFAULTS.port),
    bodyBytes: number('YR_BODY_BYTES', DEFAULTS.bodyBytes),
    timeoutMs: number('YR_TIMEOUT_MS', DEFAULTS.timeoutMs),
    logLevel: (env.YR_LOG_LEVEL ?? DEFAULTS.logLevel) as Config['logLevel'],
    metrics: env.YR_METRICS === 'true',
    aiProvider: (env.YR_AI_PROVIDER ?? DEFAULTS.aiProvider) as Config['aiProvider'],
    aiModel: env.YR_AI_MODEL ?? '',
  });
}

export function required(env: Env, key: string): string {
  const value = env[key];
  if (!value?.trim()) throw new Error(`Missing ${key}`);
  return value;
}
