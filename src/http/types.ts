import type { IncomingMessage } from 'node:http';
import type { Policy, Principal } from '../security/auth.js';

export interface Context {
  readonly requestId: string;
  readonly request: IncomingMessage;
  readonly params: Readonly<Record<string, string>>;
  readonly query: URLSearchParams;
  readonly body: unknown;
  readonly user?: Principal;
  readonly signal: AbortSignal;
}
export interface Route {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  /** Omit for public routes. An empty policy requires authentication. */
  policy?: Policy;
  validate?: (body: unknown) => boolean;
  status?: number;
  handle(ctx: Context): unknown;
}
export type Middleware = (ctx: Context, next: () => Promise<unknown>) => unknown;
