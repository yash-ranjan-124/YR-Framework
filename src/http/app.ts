import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { configure, type Config } from '../config/index.js';
import { assemble, type Factories } from '../core/modules.js';
import { HttpError } from '../core/errors.js';
import type { Graph } from '../dependencies/graph.js';
import { createLogger, type LogSink } from '../observability/logger.js';
import { Metrics } from '../observability/metrics.js';
import { authorize, type Authenticator, type Principal } from '../security/auth.js';
import { Router } from './router.js';
import type { Context, Middleware, Route } from './types.js';

export interface AppOptions {
  graph: Graph;
  modules: Factories;
  config?: Partial<Config>;
  authenticate?: Authenticator;
  sink?: LogSink;
  middleware?: readonly Middleware[];
}

async function jsonBody(req: IncomingMessage, limit: number) {
  if (!req.headers['transfer-encoding'] && !Number(req.headers['content-length'])) return;
  if (Number(req.headers['content-length']) > limit) throw new HttpError(413, 'Body too large');
  if (
    req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json' ||
    req.headers['content-encoding']
  )
    throw new HttpError(415, 'Expected uncompressed JSON');
  let bytes = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > limit) throw new HttpError(413, 'Body too large');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}

function dispatch(chain: readonly Middleware[], route: Route, ctx: Context) {
  let last = -1;
  async function run(index: number): Promise<unknown> {
    ctx.signal.throwIfAborted();
    if (index <= last) throw new Error('next called more than once');
    last = index;
    const fn = chain[index];
    return fn ? fn(ctx, () => run(index + 1)) : route.handle(ctx);
  }
  return run(0);
}

export async function createApp(options: AppOptions) {
  const config = configure(options.config);
  const logger = createLogger(config.logLevel, options.sink);
  const metrics = new Metrics();
  const assembled = await assemble(options.graph, options.modules, { config, logger, metrics });
  let router: Router;
  try {
    if (assembled.routes.some((r) => r.policy !== undefined) && !options.authenticate)
      throw new Error('Protected routes require an authenticator');
    router = new Router(assembled.routes);
  } catch (error) {
    await assembled.close();
    throw error;
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const requestId = randomUUID();
    const abort = new AbortController();
    const started = performance.now();
    let label = 'unmatched';
    let errorType: string | undefined;
    let finish: ((status: number) => void) | undefined;
    let timer: NodeJS.Timeout | undefined;
    res.setHeader('X-Request-Id', requestId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.once('close', () => {
      if (!res.writableFinished) abort.abort();
    });
    try {
      const target = req.url ?? '/';
      if (!target.startsWith('/')) throw new HttpError(400, 'Invalid URL');
      const separator = target.indexOf('?');
      const match = router.match(req.method!, separator < 0 ? target : target.slice(0, separator));
      if (match) label = `${match.route.method} ${match.route.path}`;
      if (config.metrics) finish = metrics.start(label);
      if (!match) throw new HttpError(404, 'Not found');
      const { route, params } = match;
      const execute = async () => {
        let user: Principal | undefined;
        if (route.policy !== undefined) {
          user = await options.authenticate!(req);
          authorize(user, route.policy);
        }
        abort.signal.throwIfAborted();
        const body = await jsonBody(req, config.bodyBytes);
        if (route.validate && route.validate(body) !== true) throw new HttpError(400, 'Invalid body');
        return dispatch(options.middleware ?? [], route, {
          request: req,
          requestId,
          params,
          user,
          body,
          signal: abort.signal,
          query: new URLSearchParams(separator < 0 ? '' : target.slice(separator + 1)),
        });
      };
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new HttpError(504, 'Request timed out'));
          abort.abort();
        }, config.timeoutMs);
      });
      const result = await Promise.race([execute(), timeout]);
      res.statusCode = route.status ?? (result === undefined ? 204 : 200);
      res.end(res.statusCode === 204 || res.statusCode === 205 ? undefined : JSON.stringify(result));
    } catch (error) {
      errorType = error instanceof Error ? error.name : 'UnknownError';
      const status = error instanceof HttpError ? error.status : 500;
      const message = error instanceof HttpError ? error.message : 'Internal server error';
      res.statusCode = status;
      if (status === 401) res.setHeader('WWW-Authenticate', 'Bearer');
      if (!req.complete) res.setHeader('Connection', 'close');
      if (!res.destroyed) res.end(JSON.stringify({ error: message, requestId }));
    } finally {
      clearTimeout(timer);
      const status = res.destroyed && !res.writableFinished ? 499 : res.statusCode;
      finish?.(status);
      logger[status >= 500 ? 'error' : 'info']('request', {
        requestId,
        route: label,
        status,
        errorType,
        durationMs: performance.now() - started,
      });
    }
  }

  const server = createServer(
    {
      requestTimeout: config.timeoutMs,
      headersTimeout: Math.min(config.timeoutMs, 10000),
      keepAliveTimeout: 5000,
    },
    (req, res) => {
      handle(req, res).catch(() => res.destroy());
    },
  );
  let starting: Promise<number> | undefined;
  let closing: Promise<void> | undefined;
  return {
    server,
    config,
    logger,
    metrics,
    listen(port = config.port, host = config.host) {
      if (closing || starting || server.listening)
        return Promise.reject(new Error('Invalid server state'));
      starting = new Promise<number>((resolve, reject) => {
        function failed(error: Error) {
          server.off('listening', ready);
          reject(error);
        }
        function ready() {
          server.off('error', failed);
          const address = server.address();
          if (!address || typeof address === 'string') return reject(new Error('No TCP address'));
          resolve(address.port);
        }
        server.once('error', failed);
        server.once('listening', ready);
        try {
          server.listen(port, host);
        } catch (error) {
          server.off('error', failed);
          failed(error as Error);
        }
      }).finally(() => {
        starting = undefined;
      });
      return starting;
    },
    close() {
      return (closing ??= (async () => {
        await starting?.catch(() => undefined);
        if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
        await assembled.close();
      })());
    },
  };
}
export type Application = Awaited<ReturnType<typeof createApp>>;
