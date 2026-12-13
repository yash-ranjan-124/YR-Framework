# <img src="../../docs/assets/yr.svg" alt="" width="36"> Protected users API

[Examples](../README.md) · **Run locally** · [Request walkthrough](../../docs/secure-users.md) · [Tests](tests/users.test.mjs)

**One endpoint, five outcomes.** Run a loopback API with two seeded profiles, real ES256 signatures, Drizzle ORM, in-memory PostgreSQL via PGlite and a choice of memory or Redis cache.

## 01 · Run the demo

Use Node.js 24.24+ and npm from the repository root. This example links the local framework with `file:../..`. Keep the checkout intact.

```sh
npm ci
npm run demo:users
```

The command builds YR, installs this example’s dependencies, opens a temporary loopback port, sends five requests and exits. It makes no identity-provider calls.

| Caller | Path | Status | X-Cache |
| --- | --- | ---: | --- |
| Anonymous | `/users/1` | 401 | — |
| Guest | `/users/1` | 403 | — |
| Member 1 | `/users/1` | 200 | MISS |
| Member 1 again | `/users/1` | 200 | HIT |
| Member 1 | `/users/2` | 404 | — |

## 02 · Try the API yourself

After the demo, run the following from the repository root.

```sh
cd examples/secure-users
npm start
```

The server binds to `127.0.0.1:3100` by default. It prints two ready-to-run curl commands. Each reads a header from a temporary file so the token stays out of your command history. Keep this terminal open.

1. In another terminal, run `curl -i http://127.0.0.1:3100/users/1` without credentials. Look for `401` and `WWW-Authenticate: Bearer`.
2. Copy the printed **member.header** command. Run it twice within 60 seconds. Check the `X-Cache` header.
3. Change the path to `/users/2` in that command. The service returns `404` even though user 2 exists.
4. Run the **guest.header** command against `/users/1`. This is a valid signed token with the wrong role, so the response is `403`.

A successful response contains only the public projection.

```json
{ "id": "1", "name": "Yash" }
```

Credentials expire in five minutes. Ctrl+C closes the pool and database and removes the temporary directory on graceful shutdown. Restart to generate fresh keys and data. An abrupt process kill can leave temporary files behind.

## 03 · Switch to Redis

Use a disposable Redis instance. If you have Docker, one way to run it locally is to start this in a separate terminal.

```sh
docker run --rm -p 127.0.0.1:6379:6379 redis:8
```

From `examples/secure-users`, run the following in a POSIX shell.

```sh
REDIS_URL=redis://127.0.0.1:6379 npm run demo
REDIS_URL=redis://127.0.0.1:6379 npm test
```

In PowerShell set `$env:REDIS_URL = 'redis://127.0.0.1:6379'` and then run `npm run demo` or `npm test`. Unset it with `Remove-Item Env:REDIS_URL` to return to memory.

The first line identifies the selected cache. Each run uses a fresh namespace because the database is also fresh. The example uses a pool of up to four connections. A configured Redis failure does not silently switch to memory.

## 04 · Change one thing

- Remove the permission in a [test fixture](tests/users.test.mjs). A member without `users:read:self` receives a 403.
- Shorten [profileTtlSeconds](src/constants/index.ts) and repeat a request after expiry. The response returns to MISS.
- Follow the [controller](src/modules/users/users.controller.ts), [service](src/modules/users/users.service.ts) and [repository](src/modules/users/users.repository.ts). Run `npm test` to verify your changes. The suite also runs `yr check` against the graph exported from the running application.

> [!WARNING]
> The issuer and seeded database are local teaching fixtures. This app has no login endpoint, durable storage or live permission revocation. Read the [production checklist](../../docs/secure-users.md#before-production) before adapting it.
