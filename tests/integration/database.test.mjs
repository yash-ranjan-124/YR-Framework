import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Database, sqlite, mysql, postgres, select, Orm } from 'yrframework';

test('PostgreSQL and MySQL use separate identifiers and bindings', () => {
  const q = select('postgres', 'users', ['name'], { id: 7, deleted: null }, 1);
  assert.deepEqual(q, {
    text: 'SELECT "name" FROM "users" WHERE "id" = $1 AND "deleted" IS NULL LIMIT $2',
    values: [7, 1],
  });
  assert.equal(select('mysql', 'users', ['id']).text, 'SELECT `id` FROM `users` LIMIT ?');
  assert.throws(() => select('postgres', 'bad table', ['id']));
  assert.throws(() => select('sqlite', 'users', []));
});

test('real SQLite transactions commit, roll back, serialize and invalidate sessions', async (t) => {
  const native = new DatabaseSync(':memory:');
  t.after(() => native.close());
  native.exec('CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT)');
  const db = sqlite(native);
  const insert = (name) => ({ text: 'INSERT INTO users(name) VALUES (?)', values: [name] });
  let expired;
  await db.transaction(async (tx) => {
    expired = tx;
    await tx.execute(insert("O'Neil"));
  });
  await assert.rejects(expired.execute(insert('late')), /closed/);
  await assert.rejects(
    db.transaction(async (tx) => {
      await tx.execute(insert('no'));
      throw new Error('fail');
    }),
    /fail/,
  );
  await Promise.all(
    ['b', 'c'].map((name) =>
      db.transaction(async (tx) => {
        await new Promise((resolve) => setImmediate(resolve));
        await tx.execute(insert(name));
      }),
    ),
  );
  const rows = await db.use((tx) => tx.rows(select('sqlite', 'users', ['name'])));
  assert.deepEqual(
    rows.map((u) => u.name),
    ["O'Neil", 'b', 'c'],
  );
});

test('rollback failure preserves both errors and discards the connection', async () => {
  let discarded;
  const db = new Database(async () => ({
    execute: async ({ text }) => {
      if (text === 'ROLLBACK') throw Error('lost');
    },
    release: (value) => {
      discarded = value;
    },
  }));
  await assert.rejects(
    db.transaction(async () => {
      throw Error('fail');
    }),
    (e) => e.errors.length === 2,
  );
  assert.equal(discarded, true);
});

test('driver adapters preserve transaction affinity and release on success', async () => {
  const calls = [];
  const release = () => calls.push('release');
  const pg = postgres({
    connect: async () => ({
      query: async (text) => {
        calls.push(text);
        return { rows: [] };
      },
      release,
    }),
  });
  const my = mysql({
    getConnection: async () => ({
      beginTransaction: async () => calls.push('BEGIN'),
      commit: async () => calls.push('COMMIT'),
      rollback: async () => calls.push('ROLLBACK'),
      execute: async (text) => {
        assert.equal(text, 'test');
        calls.push(text);
        return [[], []];
      },
      release,
    }),
  });
  for (const db of [pg, my]) {
    calls.length = 0;
    await db.transaction((tx) => tx.rows({ text: 'test', values: [] }));
    assert.deepEqual(calls, ['BEGIN', 'test', 'COMMIT', 'release']);
  }
  calls.length = 0;
  await assert.rejects(
    my.transaction(async () => {
      throw new Error('cancel');
    }),
    /cancel/,
  );
  assert.deepEqual(calls, ['BEGIN', 'ROLLBACK', 'release']);
  const orm = new Orm(
    {},
    (fn) => fn('tx'),
    async () => {},
  );
  assert.equal(await orm.transaction(async (tx) => tx), 'tx');
  await orm.close();
});
