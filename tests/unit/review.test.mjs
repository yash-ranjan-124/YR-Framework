import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createLogger,
  defineModule,
  compileModules,
  createApp,
  MemoryCache,
  Sessions,
  openai,
  anthropic,
  tokenEvents,
} from 'yrframework';

test('structured logs retain error causes, dates, collections and bigint with bounded recursion', () => {
  const events = [];
  const sink = (_level, _message, fields) => events.push(fields);
  const error = new Error('db down', { cause: new Error('token=private') });
  const fields = {
    error,
    at: new Date(0),
    tags: new Map([
      ['a', 1],
      ['password', 'private'],
    ]),
    ids: new Set([1n]),
  };
  fields.self = fields;
  createLogger('info', sink).error('boom', fields);
  const log = events[0];
  assert.deepEqual(log.tags, { a: 1, password: '[redacted]' });
  assert.equal(log.at, '1970-01-01T00:00:00.000Z');
  assert.deepEqual(log.ids, ['1']);
  assert.equal(log.self, '[circular]');
  assert.equal(log.error.message, 'db down');
  assert.equal(log.error.cause.name, 'Error');
  assert.equal(log.error.stack, undefined);
  createLogger('debug', sink, { stack: true }).error('nested', {
    error: new AggregateError([error], 'batch'),
  });
  assert.match(events[1].error.stack, /AggregateError/);
  assert.doesNotMatch(JSON.stringify(events), /private/);
});

test('derived graph inspects without executing, injects actual service and closes in dependency order', async () => {
  const calls = [];
  const users = defineModule({
    name: 'users',
    deps: [],
    async create() {
      calls.push('users');
      return {
        service: { find: () => 42 },
        close() {
          calls.push('-users');
        },
      };
    },
  });
  const orders = defineModule({
    name: 'orders',
    deps: [users],
    create({ users }, resources) {
      calls.push('orders');
      assert.equal(users.find(), 42);
      assert.equal(resources.config.port, 3000);
      return {
        service: {},
        close() {
          calls.push('-orders');
        },
      };
    },
  });
  const modules = [orders, users];
  const { graph } = compileModules(modules);
  assert.deepEqual(graph, { orders: ['users'], users: [] });
  assert.deepEqual(calls, []);
  const app = await createApp({ modules });
  assert.deepEqual(app.graph, graph);
  await app.close();
  assert.deepEqual(calls, ['users', 'orders', '-orders', '-users']);
});

test('derived graph rejects missing, substituted, duplicate and cyclic definitions before startup', async () => {
  const a = defineModule({ name: 'a', deps: [], create: () => assert.fail() });
  const b = defineModule({ name: 'b', deps: [a], create: () => assert.fail() });
  assert.throws(() => compileModules([a, a]), /Duplicate/);
  assert.throws(() => compileModules([b]), /Missing/);
  assert.throws(() => compileModules([{ ...a }, b]), /mismatched/);
  const cyclic = { name: 'x', deps: [], factory: () => assert.fail() };
  cyclic.deps.push(cyclic);
  await assert.rejects(createApp({ modules: [cyclic] }), /cycle/);
});

test('optional principal lookup observes removal and role changes without extending TTL', async () => {
  let now = 0;
  let current = { id: 'u', roles: ['admin'], permissions: [] };
  const sessions = new Sessions(new MemoryCache(5, () => now), 5, async () => current);
  const key = await sessions.issue(current);
  const check = () => sessions.authenticate({ headers: { authorization: 'Bearer ' + key } });
  current = { ...current, roles: [] };
  assert.deepEqual((await check()).roles, []);
  current = { ...current, id: 'other' };
  assert.equal(await check(), undefined);
  current = { ...current, id: 'u' };
  now = 5000;
  assert.equal(await check(), undefined);
});

test('opt-in LRU evicts least recently read without sliding expiration', async () => {
  let now = 0;
  const cache = new MemoryCache(2, () => now, 'lru');
  await cache.set('a', 1, 2);
  await cache.set('b', 2, 2);
  now = 1000;
  await cache.get('a');
  await cache.set('c', 3, 2);
  assert.equal(await cache.get('b'), undefined);
  assert.equal(await cache.get('a'), 1);
  now = 2000;
  assert.equal(await cache.get('a'), undefined);
});

test('AI adapters stream text deltas, pass abort signals and propagate provider failures', async () => {
  const signal = AbortSignal.timeout(10000);
  const client = {
    async *create(args, opts) {
      assert.equal(args.stream, true);
      assert.equal(opts.signal, signal);
      yield { type: 'response.output_text.delta', delta: 'one' };
      yield { type: 'content_block_delta', delta: { text: 'two' } };
    },
  };
  const ai = openai({ responses: client }, 'model');
  assert.deepEqual(await Array.fromAsync(tokenEvents(ai.stream('hi', signal))), [
    { event: 'token', data: 'one' },
  ]);
  const claude = anthropic({ messages: client }, 'model');
  assert.deepEqual(await Array.fromAsync(claude.stream('hi', signal)), ['two']);
  const broken = openai(
    {
      responses: {
        async *create() {
          yield { type: 'response.failed' };
        },
      },
    },
    'model',
  );
  await assert.rejects(Array.fromAsync(broken.stream('hi')), /stream failed/);
});
