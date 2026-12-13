import { LEVELS } from '../constants/index.js';
import type { Config } from '../config/index.js';

type Level = Exclude<Config['logLevel'], 'silent'>;
type Fields = Record<string, unknown>;
export type LogSink = (level: Level, message: string, fields: Fields) => void;
export type Logger = Record<Level, (message: string, fields?: Fields) => void>;

export const winston =
  (client: { log: LogSink }): LogSink =>
  (level, message, fields) =>
    client.log(level, message, fields);
export const bunyan =
  (client: Record<Level, (fields: Fields, message: string) => void>): LogSink =>
  (level, message, fields) =>
    client[level](fields, message);

const sensitive = /authorization|cookie|password|secret|token|api[-_]?key/i;
function clean(text: string) {
  return text
    .replace(/\b(Bearer|Basic)\s+\S+/gi, '$1 [redacted]')
    .replace(/(\w+:\/\/)[^/@\s]*@/g, '$1[redacted]@')
    .replace(
      /((?:authorization|cookie|password|secret|token|api[-_]?key)["']?\s*[:=]\s*)[^\r\n]+/gi,
      '$1[redacted]',
    );
}
function redact(value: unknown, stack: boolean, seen = new WeakSet<object>(), depth = 0): unknown {
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'string') return clean(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth > 6) return '[truncated]';
  if (seen.has(value)) return '[circular]';
  seen.add(value);
  const visit = (v: unknown) => redact(v, stack, seen, depth + 1);
  try {
    if (value instanceof Date) return value.toJSON();
    if (value instanceof Error)
      return {
        name: clean(value.name),
        message: clean(value.message),
        ...(stack && value.stack ? { stack: clean(value.stack) } : {}),
        ...(value.cause !== undefined ? { cause: visit(value.cause) } : {}),
        ...(value instanceof AggregateError ? { errors: visit(value.errors) } : {}),
      };
    if (value instanceof Set) return Array.from(value, visit);
    if (Array.isArray(value)) return value.map(visit);
    if (ArrayBuffer.isView(value)) return '[binary]';
    const entries =
      value instanceof Map
        ? Array.from(value, ([key, val]) => [String(key), val] as const)
        : Object.entries(value);
    return Object.fromEntries(
      entries.map(([key, val]) => [key, sensitive.test(key) ? '[redacted]' : visit(val)]),
    );
  } finally {
    seen.delete(value);
  }
}

const stdout: LogSink = (level, message, fields) =>
  console.log(JSON.stringify({ time: new Date().toISOString(), level, message, fields }));

export function createLogger(
  threshold: Config['logLevel'],
  sink: LogSink = stdout,
  options: { stack?: boolean } = {},
): Logger {
  const minimum = LEVELS.indexOf(threshold);
  if (minimum < 0) throw new Error('Invalid log level');
  function at(level: Level) {
    return (message: string, fields: Fields = {}) => {
      if (LEVELS.indexOf(level) < minimum) return;
      try {
        sink(level, clean(message), redact(fields, options.stack === true) as Fields);
      } catch {
        /* Transport failures must not change the HTTP response. */
      }
    };
  }
  return { debug: at('debug'), info: at('info'), warn: at('warn'), error: at('error') };
}
