# <img src="assets/yr.svg" alt="" width="32"> Integration recipes

[Guides](README.md) · [Users API](secure-users.md) · [Examples](../examples/README.md) · [API reference](api.md) · [Security](../SECURITY.md)

Install optional dependencies in the consuming project. The core uses structural interfaces so drivers and SDKs can be upgraded independently. Run the example commands from a built checkout. For an isolated local check use `npm install --no-save --ignore-scripts` followed by the package names.

## Data sources

| API | Behavior |
| --- | --- |
| `postgres(pgPool)` | Checks out one node-postgres client per callback |
| `mysql(mysql2Pool)` | Uses the mysql2 promise pool and prepared statements |
| `sqlite(databaseSync)` | Serializes access to one node:sqlite handle |
| `new Database(acquire)` | Custom connection with execute(statement) and release(discard) |
| `db.use(work)` / `db.transaction(work)` | Lease a session or wrap work in BEGIN, COMMIT and ROLLBACK |
| `session.rows<T>(statement)` / `session.execute(statement)` | Read row arrays or run a driver command |
| `select(driver, table, columns, where?, limit?)` | Quoted identifiers, equality and IS NULL filters, bound limit with default 100 |
| `new Orm(client, transaction, close)` | Pass through native ORM transactions, typed client and cleanup |

```ts
import { Pool } from 'pg';
import { postgres, select } from 'yrframework';

const pool = new Pool({ connectionString: storage.url, max: 10 });
const db = postgres(pool);
const result = await db.transaction(async tx => {
  const rows = await tx.rows<{ id: number }>(
    select('postgres', 'orders', ['id'], { owner_id: ownerId }, 20)
  );
  return rows;
});
// Return close: () => pool.end() from the owning factory.
```

Use a schema allowlist for identifiers and parameter binding for values. Row types do not validate runtime data. Await every operation inside its lease. Do not re-enter the serialized SQLite adapter from a transaction. SQLite uses synchronous I/O and should be isolated for expensive work. Set driver timeouts and size the total pool across replicas. Handle ambiguous commit outcomes with idempotency keys.

For Prisma supply `new Orm<PrismaClient, Prisma.TransactionClient>(client, fn => client.$transaction(fn), () => client.$disconnect())`. For TypeORM use `new Orm<DataSource, EntityManager>(source, fn => source.transaction(fn), () => source.destroy())` after initialization. Migrations, relation loading and schema generation remain ORM responsibilities.

Install `pg@8` or `mysql2@3`. Set `DATABASE_URL` to a disposable database and run `node examples/sql.mjs` to create a temporary table, write and read a bound value and commit.

The MySQL CI test pins the disposable container's public key through `MYSQL_PUBLIC_KEY_FILE`. Pinning authenticates the password exchange only. Use verified TLS for production traffic and never enable blind public key retrieval.

## Redis and sessions

Install `redis@5`. Set `REDIS_URL` and run `node examples/redis.mjs`. Use TLS and restricted credentials in production.

```ts
import { createClientPool } from 'redis';
import { redisPool, RedisCache, Sessions, type Principal } from 'yrframework';

const pool = await redisPool(createClientPool, storage.redisUrl, 8, () => logger.error('Redis unavailable'));
const sessions = new Sessions(new RedisCache<Principal>(pool, 'sessions'), 1800);
// Supply authenticate: sessions.authenticate to createApp and close the pool on shutdown.
```

`RedisCache<T>(client, namespace, codec?)` uses GET, atomic SET with EX and DEL. It defaults to JSON. Provide `{ encode, decode }` for other formats or runtime validation. `MemoryCache<T>(capacity?, clock?)` uses bounded FIFO eviction and lazy expiry for local development. Both expose `get(key)`, `set(key, value, ttlSeconds)` and `delete(key)`. A missing key returns undefined. Separate session data from untrusted cache writes.

With FIFO, even an active entry can be evicted when capacity is reached. Use `new MemoryCache(1000, Date.now, 'lru')` to refresh recency on reads without extending expiration.

## Authentication and authorization

The default session caches a principal snapshot for up to 1,800 seconds. If permissions change, revoke affected tokens or pass an async resolver as the third Sessions argument. For example, `new Sessions(store, 1800, id => directory.findActivePrincipal(id))` checks permissions on each protected request. Missing or mismatched identities fail authentication. Store failures propagate to error handling. Account for the extra lookup and its latency.

1. Verify credentials or an external identity using your application's login service. Construct the principal from trusted data.
2. Call `await sessions.issue({ id, roles, permissions })` after verification. Return the opaque token once over HTTPS. YR stores a SHA-256 digest as the key with an absolute TTL.
3. Send `Authorization: Bearer <token>`. A route with `policy: {}` requires a valid identity. `policy: { roles: ['admin'], permissions: ['orders:read'] }` requires all entries. An omitted policy makes the route public.
4. Use `authorize(user, policy)` for service checks and enforce ownership or tenancy separately. Revoke with `await sessions.revoke(token)` at logout. Reissue on privilege changes and invalidate old sessions.

`bearer(verify)` accepts an async verifier returning a principal or undefined. See [the jose example](../examples/auth0.mjs) for Auth0 API access tokens. Configure `AUTH0_ISSUER` with the HTTPS tenant origin, `AUTH0_AUDIENCE` with your API identifier and supply `authenticate: auth0(process.env)` in the composition root. Set up the tenant to emit permissions. Map custom namespaced roles explicitly if needed.

`passport(strategy)` wraps a callback adapter receiving `(req, done)`. For a stateless Passport bearer strategy use the custom callback below. Supply registered Passport and map the verified profile to your own Principal. Interactive redirects and Express session middleware need a separate HTTP integration.

```js
const authenticate = passport((req, done) => {
  const run = passportClient.authenticate('bearer', { session: false }, (error, profile) => {
    if (error || !profile) return done(error, false);
    done(null, toPrincipal(profile));
  });
  run(req, {}, error => done(error, false));
});
```

## AI

`selectAI(config, factories)` instantiates only the chosen adapter. Disabled or missing adapters throw. Skip construction when the application runs with AI off. Use `YR_AI_PROVIDER` and `YR_AI_MODEL`, load keys in config and inject clients. All adapters implement `generate(prompt, signal?)` returning text.

```ts
import OpenAI from 'openai';
import Anthropic from '@anthropic-ai/sdk';
import { selectAI, openai, anthropic, required } from 'yrframework';

const ai = selectAI(config, {
  openai: model => openai(new OpenAI({ apiKey: required(env, 'OPENAI_API_KEY') }), model),
  anthropic: model => anthropic(new Anthropic({ apiKey: required(env, 'ANTHROPIC_API_KEY') }), model, 512)
});
```

`runnable(client, inputMapper, outputMapper)` adapts LangChain and compiled LangGraph state to the same interface. [The offline SDK example](../examples/ai.mjs) exercises all four adapters. Install `openai@7 @anthropic-ai/sdk@1 @langchain/core@1 @langchain/langgraph@1` then run `node examples/ai.mjs`. Replace the stub transports before real use. The OpenAI and Anthropic adapters also expose text delta streams. See [SSE](http.md#streaming). The example exercises the installed SDK decoders using local fixtures. Tool execution stays application-owned. Keep authorization, prompt filtering, cost ceilings and output validation in your service.
