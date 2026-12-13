<p align="center">
  <img src="docs/assets/hero.svg" width="100%" alt="YR Framework — Build TypeScript APIs with explicit dependencies">
</p>

<p align="center">
  <a href="https://github.com/yash-ranjan-124/YR-Framework/actions/workflows/ci.yml"><img src="https://github.com/yash-ranjan-124/YR-Framework/actions/workflows/ci.yml/badge.svg?branch=master" alt="Checks on master"></a>
  &nbsp; <strong>v2.0.0-alpha.1</strong> &nbsp; · &nbsp; Node.js 24.24+ &nbsp; · &nbsp; ESM &nbsp; · &nbsp; <a href="LICENSE">MIT</a>
</p>

<p align="center">
  <a href="#run-the-users-api"><strong>Quickstart</strong></a> &nbsp; / &nbsp;
  <a href="docs/README.md">Docs</a> &nbsp; / &nbsp;
  <a href="examples/README.md">Examples</a> &nbsp; / &nbsp;
  <a href="docs/api.md">API reference</a> &nbsp; / &nbsp;
  <a href="SECURITY.md">Security</a>
</p>

**YR is a modular HTTP framework for TypeScript.** Declare which services a module can use. YR infers their types, validates the graph before startup and closes resources in reverse dependency order. Its Node HTTP core has **zero runtime npm dependencies**. Your application chooses the database, identity provider and SDKs.

## Run the users API

Start with a real question. Can a signed-in member read another member’s profile after it has been cached?

```sh
git clone https://github.com/yash-ranjan-124/YR-Framework.git
cd YR-Framework
npm ci
npm run demo:users
```

The demo builds the local framework, installs the example’s locked dependencies and sends five HTTP requests. It uses signed JWTs, Drizzle ORM and embedded PostgreSQL. No Docker, cloud account or API key required.

| Request | HTTP | What happened |
| --- | ---: | --- |
| No bearer token | **401** | Authentication stopped the request |
| Valid guest token | **403** | The route requires the member role |
| Member reads their profile | **200** | Cache miss. Drizzle reads only `id` and `name` |
| Member repeats the request | **200** | Cache hit. No database query |
| Member asks for another profile | **404** | Ownership check stops the lookup |

The [ownership test](examples/secure-users/tests/users.test.mjs) also primes the other member’s cache before checking access.

**[Try it with curl and Redis →](examples/secure-users/README.md)** &nbsp; · &nbsp; [Follow one request through the code](docs/secure-users.md)

## See a dependency before it runs

```ts
import { defineModule } from 'yrframework';

const users = defineModule({
  name: 'users',
  deps: [],
  create: () => ({ service: { name: () => 'Yash' } }),
});

const hello = defineModule({
  name: 'hello',
  deps: [users],
  create: ({ users }) => ({
    service: { greet: () => `Hello, ${users.name()}!` },
  }),
});
```

TypeScript infers the injected service from `deps`. Try replacing `users.name()` with `users.email()`. The compiler flags it. At startup, YR also checks missing providers, duplicate names and cycles. [Build a module with a controller](docs/modules.md#typed-modules).

## Coming from Express or NestJS?

| Familiar task | How YR handles it |
| --- | --- |
| Organize an Express router and middleware | A controller returns route objects. Choose a named [lifecycle hook](docs/http.md) or wrap the handler with `next()`. |
| Wire NestJS providers and guards | Declare dependencies in `defineModule` and put the [access policy](docs/secure-users.md) on the route. |
| Review boundaries across a growing codebase | Run `yr graph` and `yr check` on a generated project. Review the graph alongside the code. |
| Send AI tokens as they arrive | Return `sse(tokenEvents(...))` and pass the request signal to the [provider](docs/integrations.md). |

## Start your own project

For a minimal two-module server, run `npm start` at the repository root and open [localhost:3000/hello/1](http://127.0.0.1:3000/hello/1). Stop it before starting the generated app.

To scaffold against this exact checkout before npm publication, run the following from the repository root.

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

Try `GET /health` and `GET /orders`. Linking permits access to a service. The consumer chooses when to call it. [Continue the CLI tutorial](docs/modules.md).

## Evaluate the framework

> [!IMPORTANT]
> **The v2 API is in alpha.** It replaces the earlier Express MVC prototype. Review [migration notes and open gaps](docs/review.md) and the [deployment checklist](SECURITY.md) before adopting it.

- **Inspect the checks.** Run `npm run coverage` and `npm audit`. [CI](.github/workflows/ci.yml) exercises Node 24 and 26 plus PostgreSQL, MySQL, Redis and offline AI adapters.
- **Inspect the defaults.** Protected routes require an authenticator at startup. Authorization precedes JSON parsing. Unknown errors return a generic response. [Review the HTTP contracts](docs/http.md).
- **Reproduce the numbers.** Compare six servers on the [same local workload](docs/operations.md#local-benchmark). Measure your own handlers and database latency before choosing a framework.

[Contribute](CONTRIBUTING.md) &nbsp; · &nbsp; [Report a security issue privately](SECURITY.md) &nbsp; · &nbsp; [Changelog](CHANGELOG.md)
