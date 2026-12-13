# <img src="assets/yr.svg" alt="" width="36"> YR Framework documentation

[Home](../README.md) · **Guides** · [Examples](../examples/README.md) · [API](api.md) · [Security](../SECURITY.md)

## Start with a working request

**[Build a protected users API →](secure-users.md)**

Follow `GET /users/1` from a signed access token through route permissions and ownership checks to a cached Drizzle query. Run it locally and compare the first response with the second.

## Choose your path

| I want to… | Start here | See it in code |
| --- | --- | --- |
| Understand the smallest application | [Quickstart](../README.md#start-your-own-project) | [Two-module server](../examples/server.mjs) |
| Generate a project and wire services | [CLI and modules](modules.md) | [Users module](../examples/secure-users/src/modules/users/users.module.ts) |
| Add middleware and access checks | [Protected requests](secure-users.md) | [Application](../examples/secure-users/src/app.ts) |
| Validate inputs, stream data or trace a request | [HTTP lifecycle](http.md) | [HTTP contract tests](../tests/e2e/review.test.mjs) |
| Find a type, configuration key or default | [API reference](api.md) | [Public exports](../src/index.ts) |
| Connect Redis, SQL, identity or AI providers | [Integration recipes](integrations.md) | [Runnable examples](../examples/README.md) |
| Measure, debug and release | [Operations](operations.md) | [Alert rules](../examples/alerts.yml) |
| Migrate from v1 or assess risk | [Engineering review](review.md) | [Security policy](../SECURITY.md) |

## Before deployment

Review [what the example deliberately leaves out](secure-users.md#before-production). Run the [test suite](operations.md#tests) with your own credentials and data replaced by disposable fixtures. Record a performance baseline for your own workload.
