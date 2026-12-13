import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { before, after, test } from 'node:test';
import { buildApp } from '../dist/app.js';
import { localIssuer } from '../dist/security/fixtures.js';
import { UsersService } from '../dist/modules/users/users.service.js';

const issuer = await localIssuer();
const events = [];
const app = await buildApp(issuer.publicKey, undefined, (_, message, fields) => {
  events.push({ message, fields });
});
let base;
before(async () => {
  base = 'http://127.0.0.1:' + (await app.listen(0));
});
after(() => app.close());

async function get(token, id = '1') {
  const res = await fetch(base + '/users/' + id, {
    headers: token ? { authorization: 'Bearer ' + token } : {},
  });
  return { status: res.status, headers: res.headers, body: await res.json() };
}

test('early hook rejects excessive headers before JWT verification', async () => {
  assert.equal((await get('a'.repeat(4097))).status, 431);
});

test('missing, malformed, foreign, expired or incomplete tokens never reach middleware', async () => {
  const other = await localIssuer();
  const start = events.length;
  for (const token of [
    undefined,
    'invalid',
    await other.sign(),
    await issuer.sign({ exp: 1 }),
    await issuer.sign({ iss: 'https://another.example.test' }),
    await issuer.sign({ aud: 'another-api' }),
    await issuer.sign({ exp: undefined }),
    await issuer.sign({ iat: undefined }),
    await issuer.sign({ sub: '' }),
    await issuer.sign({ roles: 'member' }),
    await issuer.sign({ permissions: [42] }),
  ]) {
    const res = await get(token);
    assert.equal(res.status, 401);
    assert.equal(res.headers.get('www-authenticate'), 'Bearer');
    assert.equal(res.body.error, 'Authentication required');
  }
  assert.ok(!events.slice(start).some((e) => e.message === 'handler'));
});

test('a role and a permission are both required before the controller', async () => {
  const start = events.length;
  for (const claims of [{ roles: ['guest'] }, { permissions: [] }]) {
    assert.equal((await get(await issuer.sign(claims))).status, 403);
  }
  assert.ok(!events.slice(start).some((e) => e.message === 'handler'));
});

test('first request reads PostgreSQL, second uses cache, private columns stay out', async () => {
  const token = await issuer.sign();
  for (const cache of ['MISS', 'HIT']) {
    const res = await get(token);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-cache'), cache);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.deepEqual(res.body, { id: '1', name: 'Yash' });
    assert.ok(
      events.some(
        (e) => e.message === 'handler' && e.fields.requestId === res.headers.get('x-request-id'),
      ),
    );
  }
  assert.ok(!JSON.stringify(events).includes(token));
});

test('ownership also protects cached records and hides existence', async () => {
  const second = await issuer.sign({ sub: '2' });
  assert.deepEqual((await get(second, '2')).body, { id: '2', name: 'Mira' });
  assert.equal((await get(await issuer.sign(), '2')).status, 404);
  assert.equal((await get(await issuer.sign({ sub: '3' }), '3')).status, 404);
  assert.equal((await get(second, 'invalid')).status, 400);
});

test('service rejects a different owner without reading storage', async () => {
  const service = new UsersService({ find: () => assert.fail('unexpected repository call') });
  assert.equal(await service.profile('1', '2'), undefined);
});

test('the sample passes yr check against the graph derived from its modules', async () => {
  await writeFile('dist/graph.json', JSON.stringify(app.graph));
  execFileSync(process.execPath, ['../../dist/cli/index.js', 'check', '--file', 'dist/graph.json']);
});
