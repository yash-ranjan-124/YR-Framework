import test from 'node:test';
import assert from 'node:assert/strict';
import { defineModule, HttpError, reply, redirect, route, stream, sse } from 'yrframework';
import { withApp } from 'yrframework/testing';

function fixture(routes, options = {}) {
  const api = defineModule({
    name: 'api',
    deps: [],
    create: () => ({ service: {}, controllers: [{ routes: () => routes }] }),
  });
  return { modules: [api], ...options };
}
const get = { method: 'GET', path: '/users/:id', handle: ({ params }) => params };
const body = { method: 'POST', body: '{"id":"42"}', headers: { 'Content-Type': 'application/json' } };

test('HEAD uses GET policy and representation headers, explicit HEAD takes precedence', async () => {
  await withApp(
    fixture(
      [
        get,
        { ...get, path: '/private', policy: {} },
        { ...get, path: '/ready' },
        { method: 'HEAD', path: '/ready', status: 204, handle: () => undefined },
      ],
      { authenticate: async () => undefined },
    ),
    async (base) => {
      const before = await fetch(base + '/users/1');
      const head = await fetch(base + '/users/1', { method: 'HEAD' });
      assert.equal(head.status, 200);
      assert.equal(head.headers.get('content-length'), String((await before.text()).length));
      assert.equal(await head.text(), '');
      assert.equal((await fetch(base + '/private', { method: 'HEAD' })).status, 401);
      assert.equal((await fetch(base + '/ready', { method: 'HEAD' })).status, 204);
    },
  );
});

test('method discovery distinguishes 404, 405 and OPTIONS, respects reserved literal prefixes', async () => {
  const routes = [
    get,
    { ...get, method: 'DELETE' },
    { ...get, path: '/users/me' },
    { ...get, path: '/users/:id/posts' },
  ];
  await withApp(fixture(routes), async (base) => {
    for (const [method, status] of [
      ['OPTIONS', 204],
      ['POST', 405],
    ]) {
      const res = await fetch(base + '/users/me?test=1', { method });
      assert.equal(res.status, status);
      assert.deepEqual(res.headers.get('allow').split(', ').sort(), [
        'DELETE',
        'GET',
        'HEAD',
        'OPTIONS',
      ]);
      assert.equal(res.headers.get('access-control-allow-origin'), null);
    }
    assert.equal((await fetch(base + '/other', { method: 'OPTIONS' })).status, 404);
    assert.equal((await fetch(base + '/users/me/posts')).status, 404);
    assert.equal((await fetch(base + '/users/1/posts')).status, 200);
  });
});

test('CORS honors explicit origins, methods and request headers including error responses', async () => {
  const origin = 'https://app.example';
  const options = {
    cors: { origins: [origin], headers: ['Authorization'], credentials: true },
    authenticate: async () => undefined,
  };
  await withApp(fixture([{ ...get, policy: {} }], options), async (base) => {
    const preflight = (overrides) =>
      fetch(base + '/users/1', {
        method: 'OPTIONS',
        headers: {
          origin,
          'Access-Control-Request-Method': 'GET',
          'Access-Control-Request-Headers': 'authorization',
          ...overrides,
        },
      });
    const res = await preflight({});
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-origin'), origin);
    assert.equal(res.headers.get('access-control-allow-credentials'), 'true');
    assert.match(res.headers.get('access-control-allow-methods'), /GET/);
    assert.equal(res.headers.get('access-control-allow-headers'), 'authorization');
    const denied = await preflight({ origin: 'https://other.example' });
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get('access-control-allow-origin'), null);
    assert.equal((await preflight({ 'Access-Control-Request-Headers': 'X-other' })).status, 403);
    assert.equal((await preflight({ 'Access-Control-Request-Method': 'POST' })).status, 403);
    const unauthorized = await fetch(base + '/users/1', { headers: { origin } });
    assert.equal(unauthorized.status, 401);
    assert.equal(unauthorized.headers.get('access-control-allow-origin'), origin);
  });
});

test('dynamic replies support cookies, redirects and safe framing while plain JSON stays plain', async () => {
  const r = {
    ...get,
    handle: ({ params }) => {
      if (params.id === 'new')
        return reply({
          status: 201,
          headers: { Location: '/users/1', 'Set-Cookie': ['a=1; HttpOnly', 'b=2; Secure'] },
          body: { ok: true },
        });
      if (params.id === 'redirect') return redirect('/users/1');
      if (params.id === 'invalid') return reply({ headers: { 'Content-Length': '0' }, body: 'unsafe' });
      return { status: 404, body: 'ordinary' };
    },
  };
  await withApp(fixture([r]), async (base) => {
    const created = await fetch(base + '/users/new');
    assert.equal(created.status, 201);
    assert.equal(created.headers.get('location'), '/users/1');
    assert.equal(created.headers.getSetCookie().length, 2);
    assert.deepEqual(await created.json(), { ok: true });
    const plain = await fetch(base + '/users/1');
    assert.equal(plain.status, 200);
    assert.deepEqual(await plain.json(), { status: 404, body: 'ordinary' });
    const moved = await fetch(base + '/users/redirect', { redirect: 'manual' });
    assert.equal(moved.status, 302);
    assert.equal(moved.headers.get('location'), '/users/1');
    assert.equal((await fetch(base + '/users/invalid')).status, 500);
  });
});

test('stream and SSE send incremental chunks and encode newlines safely', async () => {
  async function* bytes() {
    yield Buffer.from('ab');
    yield 'cd';
  }
  async function* events() {
    yield { id: '42', event: 'token', data: 'one\ntwo' };
    yield { data: { done: true } };
  }
  await withApp(
    fixture([
      { ...get, handle: ({ params }) => (params.id === 'events' ? sse(events()) : stream(bytes())) },
    ]),
    async (base) => {
      assert.equal(await (await fetch(base + '/users/bytes')).text(), 'abcd');
      const res = await fetch(base + '/users/events');
      assert.match(res.headers.get('content-type'), /^text\/event-stream/);
      assert.equal(
        await res.text(),
        'id: 42\nevent: token\ndata: one\ndata: two\n\ndata: {"done":true}\n\n',
      );
    },
  );
});

test('pre-auth short circuit and schema transforms run in order, documentation includes input shape', async () => {
  const calls = [];
  const schema = {
    '~standard': {
      version: 1,
      vendor: 'test',
      jsonSchema: { input: () => ({ type: 'object' }) },
      async validate(input) {
        calls.push('schema');
        return input?.id ? { value: Number(input.id) } : { issues: [{ message: 'details' }] };
      },
    },
  };
  const r = route({
    ...get,
    method: 'POST',
    policy: {},
    schema,
    handle: (ctx) => {
      calls.push('handle');
      return ctx.body + 1;
    },
  });
  const options = {
    authenticate: async () => {
      calls.push('auth');
      return { id: 'u', roles: [], permissions: [] };
    },
    middleware: [
      (_, next) => {
        calls.push('middleware');
        return next();
      },
    ],
    hooks: {
      onRequest(ctx) {
        calls.push('request');
        if (ctx.request.headers.block) throw new HttpError(429, 'Too many requests');
      },
      preAuth() {
        calls.push('preAuth');
      },
      preValidation(ctx) {
        calls.push('preValidation');
        assert.equal(typeof ctx.body, 'object');
      },
      preHandler(ctx) {
        calls.push('preHandler');
        assert.equal(ctx.body, 42);
      },
      onSend(_, value) {
        calls.push('send');
        return reply({ status: 201, body: value });
      },
      onResponse() {
        calls.push('response');
      },
      onError() {
        calls.push('error');
      },
    },
  };
  await withApp(fixture([r], options), async (base, app) => {
    const endpoint = base + '/users/1';
    const res = await fetch(endpoint, body);
    assert.equal(res.status, 201);
    assert.equal(await res.json(), 43);
    assert.deepEqual(calls, [
      'request',
      'preAuth',
      'auth',
      'preValidation',
      'schema',
      'preHandler',
      'middleware',
      'handle',
      'send',
      'response',
    ]);
    calls.length = 0;
    assert.equal((await fetch(endpoint, { headers: { block: 'yes' } })).status, 429);
    assert.deepEqual(calls, ['request', 'error', 'response']);
    const invalid = await fetch(endpoint, { ...body, body: '{}' });
    assert.equal(invalid.status, 400);
    assert.doesNotMatch(await invalid.text(), /details/);
    const doc = app.openApi({ title: 'Test', version: '1' });
    const operation = doc.paths['/users/{id}'].post;
    assert.equal(operation.parameters[0].name, 'id');
    assert.equal(operation.requestBody.content['application/json'].schema.type, 'object');
    assert.deepEqual(operation.security, [{ bearerAuth: [] }]);
  });
});

test('500 log contains diagnostic detail, client gets safe error and trace headers require trust', async () => {
  const logs = [],
    spans = [];
  const traceparent = '00-' + 'a'.repeat(32) + '-' + 'b'.repeat(16) + '-01';
  const headers = { 'X-Request-ID': 'request-123', traceparent };
  const r = {
    ...get,
    handle() {
      throw new Error('db down password=private');
    },
  };
  const options = {
    config: { logLevel: 'error' },
    sink: (_level, _msg, fields) => logs.push(fields),
    startSpan(ctx) {
      return {
        setAttribute() {},
        setStatus() {},
        end() {
          spans.push(ctx.traceparent);
        },
      };
    },
  };
  for (const trust of [false, true]) {
    await withApp(fixture([r], { ...options, trustRequestHeaders: trust }), async (base) => {
      const res = await fetch(base + '/users/1', { headers });
      assert.equal(res.status, 500);
      assert.equal(res.headers.get('x-request-id') === 'request-123', trust);
      assert.doesNotMatch(await res.text(), /db down|private/);
      assert.match(logs.at(-1).error.message, /db down/);
      assert.doesNotMatch(JSON.stringify(logs), /private/);
      assert.equal(spans.at(-1), trust ? traceparent : undefined);
    });
  }
});

test('SSE stops its producer when the client disconnects', { timeout: 5000 }, async () => {
  const stopped = Promise.withResolvers();
  const finished = Promise.withResolvers();
  async function* events(signal) {
    try {
      yield { data: 'first' };
      if (!signal.aborted)
        await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));
    } finally {
      stopped.resolve(signal.aborted);
    }
  }
  const app = fixture([{ ...get, handle: ({ signal }) => sse(events(signal)) }], {
    hooks: { onResponse: ({ status }) => finished.resolve(status) },
  });
  await withApp(app, async (base) => {
    const res = await fetch(base + '/users/1');
    const reader = res.body.getReader();
    const { value } = await reader.read();
    assert.equal(new TextDecoder().decode(value), 'data: first\n\n');
    await reader.cancel();
    assert.equal(await stopped.promise, true);
    assert.equal(await finished.promise, 499);
  });
});

test('untrusted trace shapes are discarded and failing observers cannot replace responses', async () => {
  const options = {
    trustRequestHeaders: true,
    startSpan() {
      throw Error('telemetry unavailable');
    },
    hooks: {
      onResponse() {
        throw Error('observer unavailable');
      },
    },
  };
  const routes = [{ ...get, handle: (ctx) => ({ id: ctx.requestId, trace: ctx.traceparent }) }];
  await withApp(fixture(routes, options), async (base) => {
    const res = await fetch(base + '/users/1', {
      headers: {
        'x-request-id': 'bad id',
        traceparent: '00-' + '0'.repeat(32) + '-' + '1'.repeat(16) + '-01',
      },
    });
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.trace, undefined);
    assert.notEqual(data.id, 'bad id');
  });
});
