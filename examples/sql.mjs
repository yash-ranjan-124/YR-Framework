// Use a disposable database. Temporary tables belong to the acquired connection.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { postgres, mysql, required, select } from 'yrframework';

const url = required(process.env, 'DATABASE_URL');
const driver = new URL(url).protocol === 'mysql:' ? 'mysql' : 'postgres';
const pool =
  driver === 'mysql'
    ? (await import('mysql2/promise')).createPool({
        uri: url,
        serverPublicKey: process.env.MYSQL_PUBLIC_KEY_FILE
          ? readFileSync(process.env.MYSQL_PUBLIC_KEY_FILE, 'utf8')
          : undefined,
      })
    : new (await import('pg')).Pool({ connectionString: url });
const db = driver === 'mysql' ? mysql(pool) : postgres(pool);
try {
  await db.transaction(async (tx) => {
    await tx.execute({
      text: 'CREATE TEMPORARY TABLE yr_demo (id INTEGER, name VARCHAR(64))',
      values: [],
    });
    await tx.execute({
      text: 'INSERT INTO yr_demo VALUES ' + (driver === 'mysql' ? '(?, ?)' : '($1, $2)'),
      values: [1, "O'Neil"],
    });
    const rows = await tx.rows(select(driver, 'yr_demo', ['name'], { id: 1 }, 1));
    assert.equal(rows[0].name, "O'Neil");
    await tx.execute({ text: 'DROP TABLE yr_demo', values: [] });
  });
  console.log(driver, 'round trip passed');
} finally {
  await pool.end();
}
