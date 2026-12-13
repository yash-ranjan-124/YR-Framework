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

function redact(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (depth > 6) return '[truncated]';
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, val]) => [
      key,
      /authorization|cookie|password|secret|token|api[-_]?key/i.test(key)
        ? '[redacted]'
        : redact(val, depth + 1),
    ]),
  );
}

const stdout: LogSink = (level, message, fields) =>
  console.log(JSON.stringify({ time: new Date().toISOString(), level, message, fields }));

export function createLogger(threshold: Config['logLevel'], sink: LogSink = stdout): Logger {
  const minimum = LEVELS.indexOf(threshold);
  if (minimum < 0) throw new Error('Invalid log level');
  function at(level: Level) {
    return (message: string, fields: Fields = {}) => {
      if (LEVELS.indexOf(level) < minimum) return;
      // A broken transport must not change the response.
      try {
        sink(level, message, redact(fields) as Fields);
      } catch {
        /* isolate sink errors */
      }
    };
  }
  return { debug: at('debug'), info: at('info'), warn: at('warn'), error: at('error') };
}
