import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createApp,
  HttpError,
  Sessions,
  MemoryCache,
  Controller,
  Service,
  Repository,
} from 'yrframework';
import { withApp, override } from 'yrframework/testing';

class Names extends Repository {
  find(id) {
    return this.db.get(id);
  }
}
class Users extends Service {
  name(id) {
    return this.repository.find(id);
  }
}
class Greetings extends Controller {
  routes() {
    return [
      {
        method: 'GET',
        path: '/hello/:id',
        handle: (ctx) => ({ name: this.service.name(ctx.params.id), q: ctx.query.get('q') }),
      },
      { method: 'GET', path: '/hello/me', handle: () => 'literal' },
      {
        method: 'POST',
        path: '/hello',
        status: 201,
        validate: (body) => typeof body?.x === 'number',
        handle: (ctx) => ctx.body,
      },
      { method: 'DELETE', path: '/hello', handle: () => undefined },
      {
        method: 'GET',
        path: '/admin',
        policy: { roles: ['admin'], permissions: ['read'] },
        handle: (ctx) => ctx.user.id,
      },
      {
        method: 'GET',
        path: '/bad',
        handle() {
          throw new HttpError(409, 'Conflict');
        },
      },
      {
        method: 'GET',
        path: '/fail',
        handle() {
          throw new Error('private');
        },
      },
      {
        method: 'GET',
        path: '/slow',
        handle: ({ signal }) => new Promise((resolve) => signal.addEventListener('abort', resolve)),
      },
    ];
  }
}
const sessions = new Sessions(new MemoryCache());
const opts = {
  graph: { welcome: ['users'], users: [] },
  modules: {
    users: () => ({ service: new Users(new Names(new Map([['a b', 'Yash']]))) }),
    welcome: ({ get }) => ({ service: {}, controllers: [new Greetings(get('users'))] }),
  },
  authenticate: sessions.authenticate,
  config: { logLevel: 'silent', metrics: true, bodyBytes: 12 },
};

test('two modules, path params, query, static precedence, bounded metrics, middleware', async () => {
  const trace = [];
  await withApp(
    {
      ...opts,
      middleware: [
        async (_ctx, next) => {
          trace.push(1);
          const value = await next();
          trace.push(2);
          return value;
        },
      ],
    },
    async (base, app) => {
      const res = await fetch(base + '/hello/a%20b?q=42');
      assert.equal(res.status, 200);
      assert.ok(res.headers.has('x-request-id'));
      assert.deepEqual(await res.json(), { name: 'Yash', q: '42' });
      assert.deepEqual(trace, [1, 2]);
      assert.equal(await (await fetch(base + '/hello/me')).json(), 'literal');
      assert.equal((await fetch(base + '/hello/%xx')).status, 400);
      assert.equal((await fetch(base + '/absent')).status, 404);
      assert.equal((await fetch(base + '/hello', { method: 'DELETE' })).status, 204);
      assert.match(app.metrics.render(), /GET \/hello\/:id/);
      assert.doesNotMatch(app.metrics.render(), /a%20b|absent/);
    },
  );
});

test('inject fake service without changing consumer code', async () => {
  const modules = override(opts.modules, 'users', { name: () => 'fake' });
  await withApp({ ...opts, modules }, async (base) => {
    assert.equal((await (await fetch(base + '/hello/1')).json()).name, 'fake');
  });
});

test('bounded JSON, content type, validation and safe exception mapping', async () => {
  await withApp(opts, async (base) => {
    const send = async (body, type = 'application/json') =>
      (
        await fetch(base + '/hello', {
          method: 'POST',
          body,
          headers: { 'Content-Type': type },
        })
      ).status;
    assert.equal(await send('{"x":7}'), 201);
    assert.equal(await send('{"x":'), 400);
    assert.equal(await send('{}'), 400);
    assert.equal(await send('1234567890123'), 413);
    assert.equal(await send('{}', 'text/plain'), 415);
    assert.equal((await fetch(base + '/bad')).status, 409);
    const err = await fetch(base + '/fail');
    assert.equal(err.status, 500);
    assert.doesNotMatch(await err.text(), /private/);
  });
});

test('protected routes fail closed, distinguish 401/403 and respect revocation', async () => {
  await assert.rejects(createApp({ ...opts, authenticate: undefined }), /authenticator/);
  await withApp(opts, async (base) => {
    const call = (token) =>
      fetch(base + '/admin', { headers: token ? { authorization: 'Bearer ' + token } : {} });
    assert.equal((await call()).status, 401);
    const limited = await sessions.issue({ id: 'u1', roles: ['admin'], permissions: [] });
    assert.equal((await call(limited)).status, 403);
    const full = await sessions.issue({ id: 'u2', roles: ['admin'], permissions: ['read'] });
    assert.equal(await (await call(full)).json(), 'u2');
    await sessions.revoke(full);
    assert.equal((await call(full)).status, 401);
  });
});

test('timeouts and duplicate next calls produce controlled errors', async () => {
  await withApp({ ...opts, config: { timeoutMs: 100 } }, async (base) => {
    assert.equal((await fetch(base + '/slow')).status, 504);
  });
  await withApp(
    {
      ...opts,
      middleware: [
        async (_, next) => {
          await next();
          return next();
        },
      ],
    },
    async (base) => {
      assert.equal((await fetch(base + '/hello/me')).status, 500);
    },
  );
});

test('duplicate patterns are rejected and initialized modules cleaned up', async () => {
  let closed = false;
  const routes = () => ['/:one', '/:two'].map((path) => ({ method: 'GET', path, handle() {} }));
  await assert.rejects(
    createApp({
      graph: { a: [] },
      modules: {
        a: () => ({
          service: {},
          controllers: [{ routes }],
          close: () => {
            closed = true;
          },
        }),
      },
    }),
    /Duplicate route/,
  );
  assert.ok(closed);
});

test('private scraper exposes only /metrics, separately from user routes', async (t) => {
  const { metricsServer, Metrics } = await import('yrframework');
  const server = metricsServer(new Metrics());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  assert.equal((await fetch(base)).status, 404);
  const res = await fetch(base + '/metrics');
  assert.match(res.headers.get('content-type'), /text\/plain/);
  assert.match(await res.text(), /yr_http_in_flight 0/);
});

test('concurrent startup and shutdown cannot leak an open port', async () => {
  const app = await createApp(opts);
  const start = app.listen(0);
  const duplicate = assert.rejects(app.listen(0), /Invalid server state/);
  await Promise.all([start, duplicate, app.close()]);
  assert.equal(app.server.listening, false);
});
