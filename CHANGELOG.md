# Changelog

## 2.0.0-alpha.1 — unreleased

- Replace the Express MVC starter with a strict TypeScript Node HTTP runtime, explicit graph and lifecycle hooks.
- Add CLI scaffolding, layer checks, session policies, structured logging, Prometheus metrics, driver and AI adapters.
- Include testing helpers, SDK examples, a benchmark harness, migration guidance and CI configuration.
- Breaking changes include Node 24.24+, ESM, JSON routes and removal of the old model loader, view engine and embedded database configuration. See [migration guidance](docs/review.md).

### Review fixes

- Support opt-in typed module definitions, generated graph snapshots and stricter CLI checks.
- Add HEAD fallback, automatic OPTIONS, method discovery, CORS, lifecycle hooks, dynamic replies, streaming and SSE.
- Add Standard Schema validation, OpenAPI metadata, trace correlation, session refresh and structured error logs.
- Compare six HTTP servers in the isolated benchmark.
