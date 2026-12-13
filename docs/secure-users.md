# <img src="assets/yr.svg" alt="" width="36"> From a bearer token to a database row

[Guides](README.md) · **Protected requests** · [Run the API](../examples/secure-users/README.md) · [HTTP lifecycle](http.md)

A member can read their own profile. A guest cannot. Even a member with the right permission cannot read another member’s profile. The distinction matters because a cache hit can bypass the database entirely.

Run `npm ci && npm run demo:users` at the repository root. Then follow the same request through the files below.

## The request path

```mermaid
flowchart TD
    A["GET /users/1"] --> B["preAuth · bound header size"]
    B --> C{"JWT verified?"}
    C -->|No| E["401"]
    C -->|Yes| D{"Member and permission?"}
    D -->|No| F["403"]
    D -->|Yes| G["Timing middleware"]
    G --> H["Controller · parse ID"]
    H --> I{"Service · own profile?"}
    I -->|No| J["404"]
    I -->|Yes| K["Repository · cache lookup"]
    K -->|Hit| R["200 · id and name"]
    K -->|Miss| L["Drizzle · PostgreSQL"]
    L -->|Found| M["Cache for 60 seconds"]
    L -->|Absent| J
    M --> R
    classDef ok fill:#103e3c,stroke:#48dfc4,color:#ebfffb
    classDef stop fill:#4e2333,stroke:#ff94a8,color:#fff2f5
    class R,M ok
    class E,F,J stop
```

The diagram follows a well-formed GET. The early header limit can also return 431. A malformed profile ID returns 400. The application logs the final status and request ID even when an early check rejects the caller.

## 01 · Choose the right extension point

Start in [app.ts](../examples/secure-users/src/app.ts). YR resolves the route and invokes `preAuth` before checking credentials. A protected route runs `authenticate` and the policy check **before** body parsing. For routes with JSON, validation also finishes before ordinary middleware.

| Need | Use | Reason |
| --- | --- | --- |
| Record every incoming request or apply an early limit | `onRequest` | Runs before route matching |
| Cap an authorization header on matched requests | `preAuth` | Reject expensive input before verification |
| Verify a credential and construct a principal | `authenticate` | YR invokes this for routes with a policy |
| Require roles and permissions | Route `policy` | Runs before body parsing |
| Inspect validated input or time a handler | `preHandler` or middleware | Receives the handler context |
| Record all outcomes, including 401 and 403 | `onResponse` | Rejected requests never reach handler middleware |

The middleware below measures the downstream handler, including its service and data calls. Returning the result preserves the response. The `finally` block also runs on exceptions. For a streamed response, the timer stops when the handler returns the stream. Use `onResponse` for the full transmission.

```ts
const timeHandler: Middleware = async ({ requestId, route }, next) => {
  const start = performance.now();
  try {
    return await next();
  } finally {
    log.info('handler', { requestId, route, durationMs: performance.now() - start });
  }
};
```

Call `next()` once. Keep authorization headers, raw URLs, cookies and response bodies out of logs. The example logs the route template and the framework-generated correlation ID.

## 02 · Authenticate the caller

[verify.ts](../examples/secure-users/src/security/verify.ts) passes a verifier to YR’s `bearer()` helper. The helper extracts the token. The application uses `jose` to verify it against the configured public key.

```ts
const { payload } = await jwtVerify(token, publicKey, {
  algorithms: [jwt.algorithm],
  typ: jwt.type,
  issuer: jwt.issuer,
  audience: jwt.audience,
  requiredClaims: ['sub', 'exp', 'iat'],
  maxTokenAge: jwt.lifetime,
});
```

The [constants](../examples/secure-users/src/constants/index.ts) fix ES256, token type `at+jwt`, issuer, audience and a five-minute maximum age. The verifier checks the subject format and requires arrays of strings for roles and permissions. Only then does it return a YR principal. Missing or invalid credentials lead to a generic 401 with a Bearer challenge.

The [local issuer](../examples/secure-users/src/security/fixtures.ts) creates a fresh key pair for each run. Only the public key enters `buildApp`. Never use this test issuer to authenticate real users.

## 03 · Authorize the action, then the resource

The [controller](../examples/secure-users/src/modules/users/users.controller.ts) declares `policy: readProfile`. YR requires **every** listed role and permission. A policy of `{}` requires authentication alone. Omitting the policy makes the route public.

```ts
export const readProfile = {
  roles: ['member'],
  permissions: ['users:read:self'],
} as const;
```

A verified guest fails with 403. A member can reach the controller, which validates the path ID, passes the verified actor ID to the service and maps the result to HTTP.

The [service](../examples/secure-users/src/modules/users/users.service.ts) owns the rule for this record. It compares the identity from the token to the requested account **before any cache lookup**.

```ts
async profile(actorId: string, requestedId: string) {
  if (actorId !== requestedId) return;
  return this.repository.find(requestedId);
}
```

A different owner and a missing record produce the same 404 response. The [tests](../examples/secure-users/tests/users.test.mjs) exercise an already-cached second user and separately verify that a denied lookup never calls the repository.

## 04 · Keep persistence behind the repository

The [module factory](../examples/secure-users/src/modules/users/users.module.ts) creates a PGlite database, initializes Drizzle, seeds two records and chooses a cache. It constructs the repository, injects it into the service and gives the controller only the service. The module owns shutdown of the Redis pool and PostgreSQL instance.

The [repository](../examples/secure-users/src/modules/users/users.repository.ts) uses a cache-aside read. Both `MemoryCache` and `RedisCache` satisfy YR’s `Cache<Profile>` contract.

```ts
const [profile] = await this.db
  .select({ id: users.id, name: users.name })
  .from(users)
  .where(eq(users.id, id))
  .limit(1);
if (!profile) return;
await this.cache.set(key, profile, profileTtlSeconds);
```

A valid hit skips the query. A miss reads exactly two columns using a bound value. The email column stays out of the cache and the HTTP response. The server-side cache lives for 60 seconds. The HTTP response still carries `Cache-Control: no-store` for browsers and intermediaries.

## Before production

- **Identity.** Replace the fixture issuer with trusted provider configuration and key rotation. The [Auth0 example](../examples/auth0.mjs) shows remote JWKS verification. It returns an empty role list by default. Map your provider’s trusted role claims and subject format deliberately. Require an access token intended for this API and reject ID tokens.
- **Revocation.** JWT claims remain a snapshot until expiry. For immediate suspension or permission changes, consult an authoritative source before granting access. Keep profile caching separate from authorization decisions.
- **Data isolation.** Scope the query and cache key to the verified tenant and resource when IDs are tenant-local. Use a shared, versioned namespace across replicas of the same deployment. Invalidate on committed writes and account for concurrent readers.
- **Resilience.** Replace seeded tables with migrations and durable storage. Set connection and command deadlines. Decide whether a cache outage should fail the request or allow bounded database fallback. The tutorial propagates storage failures.
- **Deployment.** Use TLS, least-privilege credentials, network restrictions and rate limits. Review the [deployment checklist](../SECURITY.md) and [JWT best current practices](https://www.rfc-editor.org/rfc/rfc8725.html).

[Run with Redis](../examples/secure-users/README.md) · [HTTP hooks and streaming](http.md) · [SQL and session adapters](integrations.md)
