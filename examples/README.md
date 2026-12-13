# <img src="../docs/assets/yr.svg" alt="" width="36"> Examples

[Home](../README.md) · [Guides](../docs/README.md) · **Examples** · [API](../docs/api.md) · [Security](../SECURITY.md)

## Featured · Protected users API

**[Run the complete TypeScript app](secure-users/README.md)** &nbsp; · &nbsp; [Read the request walkthrough](../docs/secure-users.md)

An ES256 access token, a route policy, handler timing middleware, a controller, an ownership rule and a cache-backed Drizzle query. Start with an embedded database and switch the cache to Redis using one environment variable.

```sh
# From the repository root
npm ci
npm run demo:users
```

The demo exits after five requests. Use `npm start --prefix examples/secure-users` to keep the listener running for curl.

## Smaller examples

Run these from a checkout after `npm ci && npm run build`. The optional clients belong in the consuming application. Use the [integration recipes](../docs/integrations.md) for driver installation and settings.

| Example | Entry point | What to expect |
| --- | --- | --- |
| [Two-module HTTP server](server.mjs) | `node examples/server.mjs` | `GET /hello/1` calls another service |
| [Auth0 verifier](auth0.mjs) | Import `auth0(env)` with `jose` installed | A verified identity and permissions for `authenticate` |
| [Redis sessions](redis.mjs) | Set `REDIS_URL`, then `node examples/redis.mjs` | Issue, authenticate and revoke a session |
| [SQL transactions](sql.mjs) | Set `DATABASE_URL`, then `node examples/sql.mjs` | Write and read a temporary row using PostgreSQL or MySQL |
| [AI adapters](ai.mjs) | `node examples/ai.mjs` with the SDKs installed | Offline OpenAI, Anthropic, LangChain and LangGraph checks |
| [Prometheus alerts](alerts.yml) | Load as a rule file | See [metrics and alerts](../docs/operations.md#logs-metrics-and-alerts) |

Use disposable data stores for these examples. For MySQL, follow the [connection guidance](../docs/integrations.md#data-sources).
