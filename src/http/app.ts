import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { compileModules, type Definition } from '../core/definition.js';
import { applyOrigin, preflight, type CorsOptions } from './cors.js';
import { requestIdentity, type StartSpan } from '../observability/tracing.js';
import { send } from './reply.js';
import { openApi, parseBody } from './schema.js';
import type { Hooks, RequestContext } from './types.js';
import { configure, type Config } from '../config/index.js';
import { assemble, type Factories } from '../core/modules.js';
import { HttpError } from '../core/errors.js';
import type { Graph } from '../dependencies/graph.js';
import { createLogger, type LogSink } from '../observability/logger.js';
import { Metrics } from '../observability/metrics.js';
import { authorize, type Authenticator, type Principal } from '../security/auth.js';
import { Router } from './router.js';
import type { Context, Middleware, Route } from './types.js';

export type AppOptions = (
  { graph: Graph; modules: Factories } | { modules: readonly Definition[]; graph?: never }
) & {
  cors?: CorsOptions;
  hooks?: Hooks;
  startSpan?: StartSpan;
  trustRequestHeaders?: boolean;
  logStack?: boolean;
  config?: Partial<Config>;
  authenticate?: Authenticator;
  sink?: LogSink;
  middleware?: readonly Middleware[];
};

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
  const logger = createLogger(config.logLevel, options.sink, { stack: options.logStack });
  const metrics = new Metrics();
  const { graph, modules } = options.graph === undefined ? compileModules(options.modules) : options;
  const assembled = await assemble(graph, modules, { config, logger, metrics });
  let router: Router;
  try {
    if (assembled.routes.some((r) => r.policy !== undefined) && !options.authenticate)
      throw new Error('Protected routes require an authenticator');
    router = new Router(assembled.routes);
  } catch (error) {
    await assembled.close();
    throw error;
  }

  // Observers cannot replace an HTTP response or mask an application failure.
  function observe(callback: () => unknown) {
    try {
      Promise.resolve(callback()).catch(() => logger.warn('Observer failed'));
    } catch {
      logger.warn('Observer failed');
    }
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const abort = new AbortController();
    const signal = abort.signal;
    const base: RequestContext = {
      ...requestIdentity(req, options.trustRequestHeaders),
      request: req,
      signal,
    };
    const { requestId, traceparent } = base;
    const hooks = options.hooks;
    const started = performance.now();
    let label = 'unmatched';
    let failure: unknown;
    const finish = config.metrics ? metrics.start(label) : undefined;
    let span: ReturnType<StartSpan> | undefined;
    let timer: NodeJS.Timeout | undefined;
    let streamStatus: number | undefined;
    res.setHeader('X-Request-Id', requestId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.once('close', () => {
      if (!res.writableFinished) abort.abort();
    });
    if (options.startSpan)
      observe(() => {
        span = options.startSpan!(base);
      });

    const execute = async () => {
      applyOrigin(req, res, options.cors);
      if (hooks?.onRequest) await hooks.onRequest(base);
      signal.throwIfAborted();
      const target = req.url ?? '/';
      if (!target.startsWith('/')) throw new HttpError(400, 'Invalid URL');
      const separator = target.indexOf('?');
      const path = separator < 0 ? target : target.slice(0, separator);
      const method = req.method!;
      const match =
        router.match(method, path) ?? (method === 'HEAD' ? router.match('GET', path) : undefined);
      const corsRequest =
        method === 'OPTIONS' &&
        options.cors &&
        req.headers.origin &&
        req.headers['access-control-request-method'];
      if (!match || corsRequest) {
        const methods = router.allowed(path);
        if (!methods.length) throw new HttpError(404, 'Not found');
        res.setHeader('Allow', methods.join(', '));
        if (method !== 'OPTIONS') throw new HttpError(405, 'Method not allowed');
        if (corsRequest) preflight(req, res, options.cors!, methods);
        res.statusCode = 204;
        res.removeHeader('Content-Type');
        res.end();
        return;
      }
      const { route, params } = match;
      label = method + ' ' + route.path;
      const matched = {
        ...base,
        params,
        route: route.path,
        query: new URLSearchParams(separator < 0 ? '' : target.slice(separator + 1)),
      };
      if (hooks?.preAuth) await hooks.preAuth(matched);
      signal.throwIfAborted();
      let user: Principal | undefined;
      if (route.policy !== undefined) {
        user = await options.authenticate!(req);
        authorize(user, route.policy);
      }
      signal.throwIfAborted();
      const raw = await jsonBody(req, config.bodyBytes);
      const input = { ...matched, user, body: raw };
      if (hooks?.preValidation) await hooks.preValidation(input);
      signal.throwIfAborted();
      const ctx = route.schema ? { ...input, body: await parseBody(route.schema, raw) } : input;
      if (route.validate && route.validate(ctx.body) !== true) throw new HttpError(400, 'Invalid body');
      signal.throwIfAborted();
      if (hooks?.preHandler) await hooks.preHandler(ctx);
      const result = await dispatch(options.middleware ?? [], route, ctx);
      signal.throwIfAborted();
      const output = hooks?.onSend ? await hooks.onSend(ctx, result) : result;
      await send(res, output, route.status, signal);
    };
    try {
      const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const error = new HttpError(504, 'Request timed out');
          reject(error);
          abort.abort(error);
        }, config.timeoutMs);
      });
      await Promise.race([execute(), deadline]);
    } catch (error) {
      failure = error;
      if (hooks?.onError) observe(() => hooks.onError!(base, error));
      if (res.headersSent) {
        // A client closing an SSE connection is expected, even mid-stream.
        const disconnected =
          error instanceof Error &&
          (error.name === 'AbortError' ||
            ('code' in error && error.code === 'ERR_STREAM_PREMATURE_CLOSE'));
        streamStatus = error instanceof HttpError ? error.status : disconnected ? 499 : 500;
        res.destroy();
      } else {
        const status = error instanceof HttpError ? error.status : 500;
        const message = error instanceof HttpError ? error.message : 'Internal server error';
        res.statusCode = status;
        if (status === 401) res.setHeader('WWW-Authenticate', 'Bearer');
        if (!req.complete) res.setHeader('Connection', 'close');
        if (!res.destroyed) res.end(JSON.stringify({ error: message, requestId }));
      }
    } finally {
      clearTimeout(timer);
      const status = streamStatus ?? (res.destroyed && !res.writableFinished ? 499 : res.statusCode);
      const durationMs = performance.now() - started;
      finish?.(status, label);
      const activeSpan = span;
      if (activeSpan)
        observe(() => {
          try {
            activeSpan.setAttribute('http.route', label);
            activeSpan.setAttribute('http.response.status_code', status);
            if (status >= 500) activeSpan.setStatus({ code: 2 });
          } finally {
            activeSpan.end();
          }
        });
      if (hooks?.onResponse)
        observe(() => hooks.onResponse!({ ...base, route: label, status, durationMs }));
      logger[status >= 500 ? 'error' : 'info']('request', {
        requestId,
        route: label,
        status,
        ...(traceparent ? { traceId: traceparent.split('-')[1] } : {}),
        ...(failure instanceof Error ? { errorType: failure.name } : {}),
        ...(status >= 500 && failure instanceof Error ? { error: failure } : {}),
        durationMs,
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
    graph,
    openApi: (info: { title: string; version: string }) => openApi(assembled.routes, info),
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
