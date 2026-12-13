# <img src="assets/yr.svg" alt="" width="32"> HTTP extensions

[Guides](README.md) · [Users API](secure-users.md) · [Examples](../examples/README.md) · [API reference](api.md) · [Security](../SECURITY.md)

## Replies and method selection

Plain return values still serialize as JSON. Use `reply` when the result controls the status or headers. Ordinary objects containing a status field remain JSON. Use `redirect('/orders/1', 303)` for a redirect to a trusted location.

```ts
import { reply } from 'yrframework';

function saved(id: number, created: boolean) {
  return reply({
    status: created ? 201 : 200,
    headers: {
      Location: '/orders/' + id,
      'Set-Cookie': ['theme=dark; Secure; HttpOnly; SameSite=Lax; Path=/']
    },
    body: { id }
  });
}
```

The framework reserves response framing, request IDs and CORS headers. Declare explicit HEAD handlers for expensive GET operations. Otherwise HEAD falls back to the GET handler, runs its authorization policy and omits the body. Place the appropriate policy on each explicit route. For an existing path, unsupported methods return 405 with Allow, and automatic OPTIONS returns 204 with Allow. A missing path returns 404. Method discovery can reveal which paths exist, so use an ingress policy for private endpoints. Prefix reservation is per method. With GET /users/me and GET /users/:id/posts, GET /users/me/posts returns 404 until you register it explicitly.

## CORS and lifecycle

CORS is disabled by default. Set `cors: { origins: ['https://app.example'], headers: ['Authorization', 'Content-Type'], credentials: true }` in createApp. Configure exact trusted origins with scheme and port. Credentialed cross-origin cookies still need CSRF defenses. Preflight checks the path, method, origin and requested headers before route authentication. Disallowed preflights fail with 403. Actual requests still need authorization even if browsers block access to the response.

```mermaid
flowchart TD
  A["onRequest"] --> B["Match route"]
  B --> C["preAuth"]
  C --> D["Authenticate and authorize"]
  D --> E["Read bounded JSON"]
  E --> F["preValidation"]
  F --> G["Validate and transform"]
  G --> H["preHandler"]
  H --> I["Middleware and handler"]
  I --> J["onSend"]
  J --> K["Send response"]
  K --> L["onResponse"]
  D -->|Denied| M["onError"]
  G -->|Invalid| M
  M --> L
```

Pass hooks as a `hooks` object to createApp. The first four hooks run sequentially. Throw `HttpError` to stop processing, for example 429 in onRequest. For early hooks avoid consuming the body. `preValidation` sees raw parsed JSON. `preHandler` sees validated output. `onSend(ctx, result)` must return the outgoing value. Automatic OPTIONS and error responses skip handler hooks. `onError(ctx, error)` and `onResponse(ctx)` are best-effort observers. Their promises are not awaited, and failures are isolated. onResponse records dispatch completion, not client receipt.

## Standard Schema and OpenAPI

Install a Standard Schema v1 validator in the app. The example uses Zod 4. Define the route with `route` so TypeScript infers the validated output type. The existing boolean validator may additionally check the transformed result.

```ts
import { route } from 'yrframework';
import { z } from 'zod';

const order = route({
  method: 'POST',
  path: '/orders/:id',
  schema: z.object({ quantity: z.string().transform(Number).pipe(z.number().int().positive()) }),
  handle({ body }) {
    return { doubled: body.quantity * 2 };
  }
});
```

Validation awaits asynchronous schemas. Issues return a generic 400. Thrown errors follow the exception path. Call `app.openApi({ title: 'Orders', version: '1' })` to build a document without opening another endpoint. It describes explicit routes, path parameters, success statuses and bearer policies. Request schemas use the provider's Standard JSON Schema input converter for draft 2020-12 when available. Without a converter the request schema is unconstrained. Extend the document for response shapes, dynamic statuses, alternate authentication schemes and detailed errors.

## Streaming

`stream(chunks, { headers })` accepts an async iterable of strings or bytes and applies Node stream backpressure. `sse(events)` encodes data and optional event, id and retry fields. Metadata must be single-line. Use a generator that honors the request signal.

```ts
import { sse, tokenEvents, type Route, type StreamingAI } from 'yrframework';

export function completion(ai: StreamingAI): Route {
  return {
    method: 'POST', path: '/complete',
    policy: { permissions: ['generate'] },
    validate: value => typeof value === 'string',
    handle: ({ body, signal }) => sse(tokenEvents(ai.stream(body as string, signal)))
  };
}
```

Use a streaming fetch client for POST. Browser EventSource uses GET. The configured deadline includes streaming time. Raise it deliberately for longer generations. Forward the signal to providers. Once headers have been sent, a stream failure closes the connection. Configure proxy buffering and idle timeouts for the deployment.

## Trace correlation

Only set `trustRequestHeaders: true` behind a trusted ingress that controls incoming correlation headers. The framework accepts bounded request IDs and validates W3C version 00 traceparent syntax. It replaces invalid request IDs and ignores invalid parents. Tracing never establishes identity.

Use a configured OpenTelemetry SDK and propagator in the consuming application. The `startSpan` hook accepts a span from your tracer. YR records the route and status and ends the span. The application owns context propagation to downstream work.

```ts
import { ROOT_CONTEXT, propagation, trace, SpanKind } from '@opentelemetry/api';
import type { StartSpan } from 'yrframework';

const startSpan: StartSpan = ({ traceparent, request }) => {
  const parent = traceparent
    ? propagation.extract(ROOT_CONTEXT, { traceparent })
    : ROOT_CONTEXT;
  return trace.getTracer('orders').startSpan(request.method ?? 'HTTP', { kind: SpanKind.SERVER }, parent);
};
```
