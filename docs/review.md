# <img src="assets/yr.svg" alt="" width="32"> Engineering review and migration

[Guides](README.md) · [Users API](secure-users.md) · [Examples](../examples/README.md) · [API reference](api.md) · [Security](../SECURITY.md)

Reviewed the original master at `300549c` on 2026-12-13. It was a small Express application. Starting Core/app.js opened a socket immediately. The controller registration section was empty, so ordinary requests reached the 404 handler. Several paths used lowercase application/views while the tracked directories were Application/Views. The configured npm entry index.js did not exist. The database wrapper exposed Select only and the base model pinned a development connection. Tests, a CLI, a committed lockfile and deployment checks were absent.

## Security baseline

The old manifest ignored package-lock.json. An isolated npm install --package-lock-only --ignore-scripts followed by npm audit reconstructed the dependency tree available on the review date. This describes resolved packages, not a historical deployment or proof of exploitability.

| Package | Finding | Evidence |
| --- | --- | --- |
| ejs 2.7.4 | Critical package finding | [Template injection](https://github.com/advisories/GHSA-phwq-j96m-2c2q), [pollution protection](https://github.com/advisories/GHSA-ghr5-ch3p-vcr6) |
| mysql 2.9.0 | Moderate | [Memory exposure](https://github.com/advisories/GHSA-5f7m-mmpc-qhh4) |
| mysql-active-record and mysql-activerecord | Two moderate inherited findings | Both depended on the affected mysql package |

The alpha removes that runtime tree, commits the build lockfile and isolates benchmark dependencies. Root and benchmark npm audits each returned zero known findings at review time. Optional application packages, deployment settings, the host and business logic need separate reviews. Keep Node updated against [official advisories](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases).

The old development config contained a nonempty database password field. Assume any real reused value has been disclosed and rotate it. Replacing the file on this branch leaves earlier commits accessible.

## Moving an application

1. Keep the original checkout for reference. Generate a clean app with the v2 CLI. Migrate routes one domain at a time.
2. Move business logic into services, map ORM results in repositories, define a controller and create the module factory. Replace model names resolved through require with explicit constructor dependencies.
3. Move environment reads into config, migrate constants, add graph edges, and replace development credentials with a deployment secret store.
4. Replace Express middleware with YR middleware where the semantics fit. EJS templates, static assets, multipart uploads, WebSockets and Express plugin compatibility require separate integrations. Serve legacy pages separately during migration.
5. Run contract and authorization tests before redirecting traffic. Roll out gradually with rollback to the prior deployment and a backward-compatible database schema.

## Validation and release gaps

The local suite ran on Node 24.24.0. A clean tarball install generated and compiled a project, ran its health test and returned data through an orders-to-users dependency. Real SQLite, PostgreSQL 19.0, MariaDB 11.8.9 via mysql2 and Redis 8.12.2 were exercised. The SDK example uses real OpenAI and Anthropic clients with mocked HTTP, and local LangChain and LangGraph execution. There was no live provider billing, Auth0 tenant test, external monitoring deployment or sustained production load test.

Before stable release, collect feedback from pilot applications, test more runtime and database versions, review external authentication flows, expand schema and OpenAPI coverage, run load and resilience tests and commission an independent security review. Track adoption with repeat usage and issue resolution time. Neither market adoption nor a performance lead on different workloads can be guaranteed.
