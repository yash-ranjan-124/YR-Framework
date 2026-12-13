import test from 'node:test';
import assert from 'node:assert/strict';
import {
  order,
  mermaid,
  configure,
  loadConfig,
  required,
  createApp,
  createLogger,
  bunyan,
  winston,
  Metrics,
  HttpError,
  selectAI,
  openai,
  anthropic,
  runnable,
  MemoryCache,
  Sessions,
  authorize,
  passport,
  RedisCache,
  redisPool,
} from 'yrframework';
import { override } from 'yrframework/testing';

test('graph order, edges, cycles, typos and duplicate declarations', () => {
  const graph = { orders: ['users', 'billing'], billing: ['users'], users: [] };
  assert.deepEqual(order(graph), ['users', 'billing', 'orders']);
  assert.match(mermaid(graph), /m_orders --> m_users/);
  assert.throws(() => order({ a: ['b'], b: ['a'] }), /cycle/);
  assert.throws(() => order({ a: ['b'] }), /Unknown/);
  assert.throws(() => order({ a: ['b', 'b'], b: [] }), /Invalid/);
  assert.throws(() => order({ '../bad': [] }), /Invalid/);
});

test('startup validates graph before factories and rolls back on failures', async () => {
  const closed = [];
  const graph = { data: [], orders: [] };
  const modules = {
    data: () => ({
      service: 1,
      close() {
        closed.push('data');
      },
    }),
    orders: ({ get }) => ({
      service: get('data'),
      close() {
        closed.push('orders');
      },
    }),
  };
  await assert.rejects(createApp({ graph, modules: { data: modules.data } }), /match/);
  await assert.rejects(createApp({ graph, modules }), /Undeclared/);
  assert.deepEqual(closed, ['data']);
  const app = await createApp({ graph: { ...graph, orders: ['data'] }, modules });
  await Promise.all([app.close(), app.close()]);
  assert.deepEqual(closed, ['data', 'orders', 'data']);
  await assert.rejects(app.listen(), /Invalid/);
  assert.throws(() => override(modules, 'missing', 2));
});

test('config is immutable, validates ranges and never includes arbitrary env keys', () => {
  const c = loadConfig({ PORT: '8081', YR_METRICS: 'true', SECRET: 'private' });
  assert.equal(c.port, 8081);
  assert.equal(c.metrics, true);
  assert.equal(c.SECRET, undefined);
  assert.ok(Object.isFrozen(c));
  assert.equal(required({ X: 'test' }, 'X'), 'test');
  assert.throws(() => required({}, 'X'));
  for (const env of [
    { PORT: '99999' },
    { PORT: '0x10' },
    { YR_LOG_LEVEL: 'bad' },
    { YR_METRICS: '1' },
    { YR_TIMEOUT_MS: '0' },
    { YR_AI_PROVIDER: 'missing' },
  ])
    assert.throws(() => loadConfig(env));
  assert.throws(() => new HttpError(300, 'wrong'));
});

test('logger filters and scrubs nested fields, supports both client conventions', () => {
  const events = [];
  const logger = createLogger('info', winston({ log: (...args) => events.push(args) }));
  logger.debug('ignored');
  logger.info('ok', { request: [{ authorization: 'private', apiKey: 'private' }] });
  createLogger('error', bunyan({ error: (...args) => events.push(args) })).error('fail', { id: 1 });
  assert.equal(events.length, 2);
  assert.ok(!JSON.stringify(events).includes('private'));
  assert.deepEqual(events[1], [{ id: 1 }, 'fail']);
  createLogger('debug', () => {
    throw Error();
  }).warn('safe');
});

test('Prometheus metrics support active requests, buckets, counters and user gauges', () => {
  const m = new Metrics();
  const end = m.start('GET /users/:id');
  assert.match(m.render(), /in_flight 1/);
  end(200);
  end(200);
  m.gauge('queue_size', 9);
  assert.match(m.render(), /yr_app_queue_size 9/);
  assert.match(m.render(), /in_flight 0/);
  assert.match(m.render(), /le="\+Inf"} 1/);
  assert.throws(() => m.gauge('bad name', 0));
});

test('only selected AI factory runs, propagates signal and maps provider output', async () => {
  const signal = new AbortController().signal;
  const config = configure({ aiProvider: 'openai', aiModel: 'demo' });
  const ai = selectAI(config, {
    anthropic: () => assert.fail(),
    openai: (model) =>
      openai(
        {
          responses: {
            create: async (arg, opts) => {
              assert.equal(opts.signal, signal);
              return { output_text: arg.model + arg.input };
            },
          },
        },
        model,
      ),
  });
  assert.equal(await ai.generate('!', signal), 'demo!');
  const claude = anthropic(
    {
      messages: {
        create: async ({ messages }) => ({
          content: [{ type: 'text', text: messages[0].content }, { type: 'tool_use' }],
        }),
      },
    },
    'demo',
  );
  assert.equal(await claude.generate('hello'), 'hello');
  const graph = runnable(
    { invoke: async (input) => input },
    (prompt) => ({ prompt }),
    (state) => state.prompt,
  );
  assert.equal(await graph.generate('hello'), 'hello');
  assert.throws(() => selectAI(configure(), {}));
  assert.throws(() => selectAI(config, {}));
});

test('sessions support expiration, eviction, revocation and least privilege', async () => {
  let now = 0;
  const store = new MemoryCache(1, () => now);
  const sessions = new Sessions(store, 5);
  const user = { id: 'u', roles: ['member'], permissions: ['read'] };
  const auth = (key) => sessions.authenticate({ headers: { authorization: 'Bearer ' + key } });
  const first = await sessions.issue(user);
  assert.equal(await store.get(first), undefined);
  const second = await sessions.issue(user);
  assert.equal(await auth(first), undefined);
  const identity = await auth(second);
  authorize(identity, { roles: ['member'], permissions: ['read'] });
  assert.throws(() => authorize(identity, { permissions: ['write'] }), /Forbidden/);
  now = 5000;
  assert.equal(await auth(second), undefined);
  const third = await sessions.issue(user);
  await sessions.revoke(third);
  assert.equal(await auth(third), undefined);
  await assert.rejects(store.set('x', {}, 0));
  assert.equal(await passport((_req, done) => done(null, user))({}), user);
  await assert.rejects(passport((_req, done) => done(Error('IdP')))({}), /IdP/);
});

test('Redis uses atomic EX, codec, namespaced keys and pool bounds', async () => {
  const db = new Map();
  const client = await redisPool(
    (options, pool) => {
      assert.equal(options.url, 'redis://localhost');
      assert.equal(pool.maximum, 4);
      return {
        async connect() {},
        async close() {},
        get: (key) => db.get(key) ?? null,
        set(key, val, { EX }) {
          assert.equal(EX, 20);
          db.set(key, val);
        },
        del: (key) => db.delete(key),
      };
    },
    'redis://localhost',
    4,
  );
  const cache = new RedisCache(client, 'users');
  await cache.set('1', { name: 'test' }, 20);
  assert.equal(db.get('users:1'), '{"name":"test"}');
  assert.deepEqual(await cache.get('1'), { name: 'test' });
  await cache.delete('1');
  assert.equal(await cache.get('1'), undefined);
  await assert.rejects(cache.set('1', undefined, 1));
});
