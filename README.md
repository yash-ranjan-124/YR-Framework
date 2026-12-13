# YR Framework

**2.0.0-alpha.1** · TypeScript · Node.js 24.24+ · ESM · MIT

Build a JSON API with explicit service dependencies. YR validates the module graph before startup, constructs each service once and closes modules in reverse dependency order. The core uses Node HTTP and has zero runtime npm dependencies. Install drivers and SDKs in the application that uses them.

This is a breaking rewrite of the original Express MVC prototype. The public API is still in alpha. Use a patched LTS runtime, review the [migration and security report](docs/review.md) and validate your own workload before deploying.

## Run from the repository

```sh
git clone https://github.com/yash-ranjan-124/YR-Framework.git
cd YR-Framework
npm ci
npm test
npm start
```

Open `http://127.0.0.1:3000/hello/1` for `{"hello":"Yash"}`. Stop the example before starting another app on the same port. See [the complete two-module server](examples/server.mjs).

## Scaffold before npm publication

From the checkout, build a tarball and install that exact local package in a sibling directory. This works before the alpha is available on the public registry.

```sh
npm pack
node dist/cli/index.js new bookstore
cd bookstore
npm install ../yrframework-2.0.0-alpha.1.tgz
npx yr generate module orders
npx yr link orders health
npx yr graph
npx yr test
npm start
```

Try `GET /health` and `GET /orders`. The starter uses a small in-memory repository. A link permits access to another service. The consumer still decides when to call it. See [the walkthrough](docs/modules.md).

After publishing, create a project with `npx --package=yrframework@alpha yr new bookstore` and run `npm install` inside it.

## Typed modules and HTTP extensions

Use [typed module definitions](docs/modules.md#typed-modules) to derive the graph and infer injected services. JSON-based projects can keep their existing registry. The [HTTP guide](docs/http.md) covers dynamic replies, SSE, CORS, request hooks, Standard Schema validation, OpenAPI and tracing.

## Request path

```mermaid
flowchart TD
    R["HTTP router"] --> P{"Protected route?"}
    P -->|Yes| A["Verify identity and permissions"]
    P -->|No| V["Read and validate JSON"]
    A -->|Allowed| V
    A -->|Denied| E["401 or 403"]
    V --> M["Application middleware"]
    M --> C["Controller"]
    C --> S["Service"]
    S --> D["Repository"]
    S -->|Declared dependency| U["Other module service"]
    D --> DB["Database or cache"]
```

## Guides

| Goal | Reference |
| --- | --- |
| Generate a module, inject another service, enforce layers | [Module tutorial and CLI](docs/modules.md) |
| Configure the server, policies, middleware and lifecycle | [API reference](docs/api.md) |
| Use Redis, databases, ORM clients, Passport, Auth0 or AI SDKs | [Integration recipes](docs/integrations.md) |
| Monitor, benchmark, debug and package | [Operations](docs/operations.md) |
| Review migration, advisories and open gaps | [Engineering review](docs/review.md) |
| Contribute a patch or report a security issue | [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) |

Run `npm run coverage` for unit, integration and HTTP/CLI end-to-end tests. The comparison harness has its own lockfile under `benchmarks/`. Neither it nor its dependencies ship in the npm package.
