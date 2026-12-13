# <img src="assets/yr.svg" alt="" width="32"> Operations and release checks

[Guides](README.md) · [Users API](secure-users.md) · [Examples](../examples/README.md) · [API reference](api.md) · [Security](../SECURITY.md)

## Logs, metrics and alerts

`createLogger(level, sink?)` emits structured JSON by default. `debug`, `info`, `warn` and `error` accept a message and optional fields. Set `YR_LOG_LEVEL=silent` to disable logging. Set `sink: winston(client)` or `sink: bunyan(client)` in createApp to reuse an existing logger. A custom sink receives `(level, message, fields)`. Handle asynchronous failures in the transport. Known sensitive field names are scrubbed recursively. Keep secrets and personal data out of messages and free-form fields.

Errors retain name, message, nested causes and aggregate errors. Set `logStack: true` in app options or pass `{stack:true}` as the third createLogger argument to include stacks in a trusted sink. Unexpected 5xx failures include the error in structured logs. Dates use ISO strings, sets use arrays, maps use string keys and big integers use decimal strings. Redaction handles common sensitive fields and credential formats, but cannot reliably remove secrets from arbitrary error messages.

Set `YR_METRICS=true` and load the environment. Start a separate scrape endpoint inside your private network.

```ts
import { metricsServer } from 'yrframework';

const scraper = metricsServer(app.metrics);
scraper.listen(9464, '127.0.0.1');
app.metrics.gauge('queue_depth', 12);
// Also call scraper.close() in the application's shutdown handler.
```

Configure Prometheus to scrape `/metrics` on this port. Loopback works for a colocated collector. Use network policies and an authenticated proxy for remote scraping. The scraper has no built-in authentication. HTTP labels use route templates and status codes. `metrics.start(route)` returns an idempotent callback that accepts a status. `render()` produces Prometheus text. Use a bounded set of gauge names.

Add a Prometheus data source in Grafana. Use the following PromQL for panels and [the sample rule](../examples/alerts.yml) for sustained server errors. Tune the thresholds against a service objective.

| Panel | Query |
| --- | --- |
| Throughput by route | `sum by (route) (rate(yr_http_requests_total[5m]))` |
| In flight | `sum(yr_http_in_flight)` |
| p99 seconds by route | `histogram_quantile(0.99, sum by (le, route) (rate(yr_http_duration_seconds_bucket[5m])))` |
| App gauge | `max(yr_app_queue_depth)` |

## Tests

`npm test` builds and runs Node tests. `npm run coverage` reports line, branch and function coverage of emitted code including CLI subprocesses. Tests use an in-memory SQLite database and ephemeral HTTP ports. Additional integration examples use real services.

```js
import assert from 'node:assert/strict';
import { withApp, override } from 'yrframework/testing';

const modules = override(originalModules, 'users', { name: () => 'test' });
await withApp({ graph, modules }, async base => {
  const response = await fetch(base + '/hello/1');
  assert.equal(response.status, 200);
});
```

Use the same async function in Jest or Mocha. `override` replaces a whole module with a service fake, including removal of that module's routes. `withApp` starts a real loopback listener and closes it in a finally block. Unit-test behavior with plain constructor-injected fakes. Use contract tests for adapter substitution and end-to-end tests for policy changes.

## Local benchmark

The comparison includes Fastify and Hono alongside Express, Koa and Nest. For Hono the harness uses @hono/node-server 2.1.11.

Run `npm ci --prefix benchmarks --ignore-scripts` followed by `npm run bench`. Autocannon 9.0.0 sends GET /hello to separate production-mode server processes on loopback with 32 connections, pipeline depth one, two seconds warmup and five seconds measured per round. The order rotates. The harness checks the JSON body before load and rejects non-2xx responses, timeouts and errors. Medians of three per-round means and three p99 values follow.

| Server | Requests/s | p99 ms |
| --- | ---: | ---: |
| Hono 5.0.2 | 98,771 | 0* |
| Fastify 5.12.9 | 97,530 | 0* |
| YR 2.0.0-alpha.1 (review build) | 64,698 | 1 |
| Koa 3.3.0 | 61,923 | 1 |
| Express 5.3.0 | 37,123 | 1 |
| Nest 12.6.3 with Express | 25,883 | 2 |

\* Autocannon reported zero at whole-millisecond resolution. The requests still took time.

Measured 2026-12-13, Node 24.24.0, Linux x64, nine available CPUs. Client and servers shared the host. Logging and metrics were disabled. Koa uses a direct path check. HTTP headers, serialization behavior and framework defaults differ. No TLS, auth, database or remote I/O was included. Results vary with contention and versions. Before a production comparison measure representative traffic, saturation, cold start, memory, event loop delay, failure recovery and multi-replica behavior.

## Troubleshooting

| Symptom | Action |
| --- | --- |
| Registry drift | Inspect graph.json, run `npx yr sync` and review generated imports |
| Unknown or undeclared dependency | Add the provider and link consumer to provider. Extract a shared service for cycles |
| Protected routes require an authenticator | Supply authenticate at startup and check your verifier |
| 413, 415 or 504 | Check byte limit, JSON content type or downstream abort support |
| CLI package missing from npm | Install the locally packed tarball from the README |
| TypeScript cannot resolve modules | Install project dev dependencies and use NodeNext with .js import suffixes, plus `"types": ["node"]` in compilerOptions |
| Metrics missing | Pass loadConfig(), enable collection and start the private listener |

## Release process

Run `npm ci`, `npm run coverage`, `npm audit`, `npm pack --dry-run` and a fresh install of the tarball. Inspect its contents. Confirm npm package ownership, configure trusted publishing or strong account authentication, and use the alpha tag for prereleases. Update the version, lockfile and changelog together. Review with `npm publish --dry-run --tag alpha` before a maintainer authorizes publication. CI does not publish.
