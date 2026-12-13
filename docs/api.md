# <img src="assets/yr.svg" alt="" width="32"> API reference

[Guides](README.md) · [Users API](secure-users.md) · [Examples](../examples/README.md) · **API reference** · [Security](../SECURITY.md)

Import runtime symbols from `yrframework` and test helpers from `yrframework/testing`. The npm package includes TypeScript declarations.

## Configuration

`configure(overrides?)` merges with `DEFAULTS`, validates and freezes the result. `loadConfig(env = process.env)` reads only supported settings. Pass the result to `createApp({ config, graph, modules })`. Without it the server uses defaults. `required(env, key)` fails on blank required values. Use `node --env-file=.env dist/main.js` for local files.

| Variable | Config field | Default / accepted values |
| --- | --- | --- |
| HOST | host | 127.0.0.1 |
| PORT | port | 3000, 0 picks a free port |
| YR_BODY_BYTES | bodyBytes | 1048576, range 1 to 67108864 |
| YR_TIMEOUT_MS | timeoutMs | 30000, positive integer up to 2147483647 |
| YR_LOG_LEVEL | logLevel | info, see LEVELS for debug, info, warn, error, silent |
| YR_METRICS | metrics | false, use true to collect HTTP metrics |
| YR_AI_PROVIDER | aiProvider | off, openai, anthropic, langchain or langgraph |
| YR_AI_MODEL | aiModel | empty, set for direct SDK providers |

Add app-specific settings beside the config loader, for example `export const storage = Object.freeze({ url: required(process.env, 'DATABASE_URL') })`. Pass only the required setting into each factory. Never log a complete configuration.

## Application and module lifecycle

- `await createApp(options)` validates `graph` and `modules`, awaits factories, collects routes and returns an application. Pass an array of typed definitions to derive the graph instead. Optional fields include `config`, `sink`, `authenticate`, `middleware`, `hooks`, `cors`, `logStack`, `trustRequestHeaders` and `startSpan`.
- `order(graph)` returns dependency-first names. `mermaid(graph)` emits a diagram. `checkName(name)` validates identifiers. `assemble(graph, factories, resources)` exposes the lower-level route assembly and disposal primitive.
- A `Factory` receives `{ config, logger, metrics, get<T>(name) }` and returns `{ service, controllers?, close? }` or a promise thereof. Only the service is visible to direct consumers. Resources acquired inside a factory that fails before returning must be cleaned up by that factory.
- `Controller<S>` exposes protected `service` and requires `routes()`. `Service<R>` exposes `repository` and `Repository<D>` exposes `db`. Structural implementations are supported.
- `await app.listen(port?, host?)` returns the bound TCP port. `app.server` is a Node HTTP server. `app.config`, `app.logger` and `app.metrics` expose the shared instances. `await app.close()` drains the listener, then runs close hooks in reverse order once. Failed hooks are collected. Use a new app after closing.

## HTTP

```ts
import { HttpError, type Route } from 'yrframework';

export const createOrder: Route = {
  method: 'POST',
  path: '/accounts/:id/orders',
  status: 201,
  policy: { permissions: ['orders:write'] },
  validate: body => typeof body === 'object' && body !== null && !Array.isArray(body),
  async handle({ params, body, user }) {
    if (params.id !== user?.id) throw new HttpError(403, 'Forbidden');
    // Apply domain validation and persistence in a service before returning.
    return { owner: user.id, received: Boolean(body) };
  }
};
```

Methods are GET, HEAD, OPTIONS, POST, PUT, PATCH and DELETE. See [HTTP behavior](http.md) for method discovery and CORS. Literal segments win and reserve their prefix. `:name` captures one decoded segment. Trailing slashes are distinct. Duplicate route shapes are rejected. Empty request bodies produce `undefined`. Nonempty bodies require uncompressed JSON. Invalid JSON or a false validator returns 400, oversized input 413, unsupported media 415. Use a schema validator for untrusted objects and authorize each object separately.

`Context` supplies `request`, `requestId`, `params`, `query` (URLSearchParams), `body` (unknown), optional `user` and `signal`. A handler can return a JSON value or a promise. The default status is 200, or 204 for undefined. `HttpError(status, publicMessage)` sets a public error. Unexpected exceptions return a generic 500 with a request ID. Timeouts send 504 before headers are committed. A timed-out stream is closed. Cancellation is cooperative. Forward `signal` to downstream operations and make retried mutations idempotent.

`middleware: [async (ctx, next) => { const value = await next(); return value; }]` wraps handlers after auth and body validation. Each middleware may short circuit or call next once. Enforce ingress rate limits before the application.

## Extensions and tests

See [integration contracts](integrations.md) for sessions, Redis, SQL, ORM and model providers. [Operations](operations.md) covers logger, metrics and tests.
