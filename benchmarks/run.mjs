import { fork } from 'node:child_process';
import { once } from 'node:events';
import { availableParallelism } from 'node:os';
import assert from 'node:assert/strict';
import autocannon from 'autocannon';

console.log(process.version, process.platform, process.arch, availableParallelism(), 'available CPUs');
const kinds = ['yr', 'express', 'koa', 'nest', 'fastify', 'hono'];
const results = Object.fromEntries(kinds.map((k) => [k, []]));
for (let round = 0; round < 3; round++) {
  for (const kind of kinds) {
    const server = fork(new URL('./server.mjs', import.meta.url), [kind], {
      env: { ...process.env, NODE_ENV: 'production' },
    });
    try {
      const [port] = await Promise.race([
        once(server, 'message'),
        once(server, 'exit').then(() => {
          throw new Error('Server failed to start');
        }),
      ]);
      const config = { url: `http://127.0.0.1:${port}/hello`, connections: 32, pipelining: 1 };
      assert.deepEqual(await (await fetch(config.url)).json(), { hello: 'world' });
      await autocannon({ ...config, duration: 2 });
      const r = await autocannon({ ...config, duration: 5 });
      assert.equal(r.errors + r.non2xx + r.timeouts, 0);
      results[kind].push([r.requests.average, r.latency.p99]);
      console.log(kind, results[kind].at(-1));
    } finally {
      server.kill();
    }
  }
  kinds.push(kinds.shift());
}
const median = (list) => list.sort((a, b) => a - b)[1];
console.table(
  Object.entries(results).map(([name, res]) => ({
    name,
    rps: median(res.map((r) => r[0])),
    p99ms: median(res.map((r) => r[1])),
  })),
);
