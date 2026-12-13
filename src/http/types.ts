import type { IncomingMessage } from 'node:http';
import type { Policy, Principal } from '../security/auth.js';
import type { StandardSchema } from './schema.js';

export interface RequestContext {
  readonly requestId: string;
  readonly request: IncomingMessage;
  readonly signal: AbortSignal;
  /** Validated incoming W3C version 00, only when explicitly trusted. */
  readonly traceparent?: string;
}
export interface MatchedRequest extends RequestContext {
  readonly params: Readonly<Record<string, string>>;
  readonly query: URLSearchParams;
  readonly route: string;
}
export interface Context<Body = unknown> extends MatchedRequest {
  readonly body: Body;
  readonly user?: Principal;
}
export interface Route {
  method: 'GET' | 'HEAD' | 'OPTIONS' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  policy?: Policy;
  validate?: (body: unknown) => boolean;
  schema?: StandardSchema;
  status?: number;
  handle(ctx: Context): unknown;
}
export type Middleware = (ctx: Context, next: () => Promise<unknown>) => unknown;
type Hook<C> = (ctx: C) => void | Promise<void>;
export interface Hooks {
  onRequest?: Hook<RequestContext>;
  preAuth?: Hook<MatchedRequest>;
  preValidation?: Hook<Context>;
  preHandler?: Hook<Context>;
  onSend?: (ctx: Context, result: unknown) => unknown;
  onError?: (ctx: RequestContext, error: unknown) => void | Promise<void>;
  onResponse?: Hook<RequestContext & { route: string; status: number; durationMs: number }>;
}
