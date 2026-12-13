import assert from 'node:assert/strict';
import { createClientPool } from 'redis';
import { redisPool, RedisCache, Sessions, required } from 'yrframework';

const pool = await redisPool(createClientPool, required(process.env, 'REDIS_URL'), 4);
try {
  const sessions = new Sessions(new RedisCache(pool, 'sessions'), 60);
  const key = await sessions.issue({ id: 'demo', roles: ['member'], permissions: ['read'] });
  const req = { headers: { authorization: 'Bearer ' + key } };
  assert.equal((await sessions.authenticate(req)).id, 'demo');
  await sessions.revoke(key);
  assert.equal(await sessions.authenticate(req), undefined);
  console.log('Redis session round trip passed');
} finally {
  await pool.close();
}
