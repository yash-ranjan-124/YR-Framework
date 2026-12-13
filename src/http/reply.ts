import { validateHeaderName, validateHeaderValue, type ServerResponse } from 'node:http';
import { pipeline } from 'node:stream/promises';

export type Headers = Record<string, string | string[]>;
export type ReplyOptions = { status?: number; headers?: Headers; body?: unknown };
export type Chunks = AsyncIterable<string | Uint8Array>;
export interface ServerEvent {
  data: unknown;
  event?: string;
  id?: string;
  retry?: number;
}

/** A distinct value keeps ordinary JSON objects with status/body fields working. */
export class Reply {
  constructor(
    readonly options: ReplyOptions,
    readonly chunks?: Chunks,
  ) {}
}
export function reply(options: ReplyOptions) {
  return new Reply(options);
}
export function stream(chunks: Chunks, options: Omit<ReplyOptions, 'body'> = {}) {
  return new Reply(options, chunks);
}
export function redirect(location: string, status: 301 | 302 | 303 | 307 | 308 = 302) {
  return reply({ status, headers: { Location: location } });
}

async function* encode(events: AsyncIterable<ServerEvent>) {
  for await (const { data, event, id, retry } of events) {
    const lines: string[] = [];
    for (const [key, value] of Object.entries({ id, event })) {
      if (value === undefined) continue;
      if (/[\r\n\0]/.test(value)) throw new TypeError('Invalid event field');
      lines.push(`${key}: ${value}`);
    }
    if (retry !== undefined) {
      if (!Number.isSafeInteger(retry) || retry < 0) throw new TypeError('Invalid retry');
      lines.push(`retry: ${retry}`);
    }
    const text = typeof data === 'string' ? data : JSON.stringify(data);
    if (text === undefined) throw new TypeError('Missing event data');
    for (const line of text.split(/\r\n?|\n/)) lines.push('data: ' + line);
    yield lines.join('\n') + '\n\n';
  }
}
export function sse(events: AsyncIterable<ServerEvent>) {
  return stream(encode(events), {
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Accel-Buffering': 'no' },
  });
}

const managed =
  /^(?:content-length|transfer-encoding|connection|upgrade|keep-alive|trailer|x-request-id|access-control-.+)$/i;
export async function send(
  res: ServerResponse,
  result: unknown,
  defaultStatus: number | undefined,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const response = result instanceof Reply ? result : undefined;
  const body = response ? response.options.body : result;
  const chunks = response?.chunks;
  const status =
    response?.options.status ?? defaultStatus ?? (body === undefined && !chunks ? 204 : 200);
  if (!Number.isInteger(status) || status < 200 || status > 599)
    throw new RangeError('Invalid response status');
  const empty = status === 204 || status === 205 || status === 304;
  const payload = empty || chunks ? undefined : JSON.stringify(body);
  const headers = Object.entries(response?.options.headers ?? {});
  for (const [name, value] of headers) {
    if (managed.test(name)) throw new TypeError('Reserved response header');
    validateHeaderName(name);
    for (const v of Array.isArray(value) ? value : [value]) validateHeaderValue(name, v);
  }
  if ((empty || res.req.method === 'HEAD') && chunks) {
    await chunks[Symbol.asyncIterator]().return?.();
    signal.throwIfAborted();
  }
  res.statusCode = status;
  if (chunks) res.setHeader('Content-Type', 'application/octet-stream');
  for (const [name, value] of headers) res.setHeader(name, value);
  if (empty) res.removeHeader('Content-Type');
  if (status === 205) res.setHeader('Content-Length', 0);
  if (payload !== undefined) res.setHeader('Content-Length', Buffer.byteLength(payload));
  if (empty || res.req.method === 'HEAD') {
    res.end();
    return;
  }
  if (!chunks) {
    res.end(payload);
    return;
  }
  res.flushHeaders();
  await pipeline(chunks, res, { signal });
}
