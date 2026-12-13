import type { IncomingMessage } from 'node:http';
import { randomUUID } from 'node:crypto';
import type { RequestContext } from '../http/types.js';

export function requestIdentity(req: IncomingMessage, trust = false) {
  const id = req.headers['x-request-id'];
  const requestId =
    trust && typeof id === 'string' && /^[a-zA-Z0-9._-]{1,128}$/.test(id) ? id : randomUUID();
  const parent = req.headers.traceparent;
  if (
    trust &&
    typeof parent === 'string' &&
    /^00-(?!0{32}-)[\da-f]{32}-(?!0{16}-)[\da-f]{16}-[\da-f]{2}$/.test(parent)
  )
    return { requestId, traceparent: parent };
  return { requestId };
}

/** Optional OpenTelemetry-style span lifecycle. Keep the SDK in the consumer. */
export type StartSpan = (ctx: RequestContext) => {
  setAttribute(key: string, value: string | number): unknown;
  setStatus(status: { code: 2 }): unknown;
  end(): void;
};
