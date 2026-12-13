import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from './app.js';
import { settings } from './config/index.js';
import { localIssuer } from './security/fixtures.js';
import { jwt } from './constants/index.js';

const demo = process.argv.includes('--demo');
const options = settings();
const issuer = await localIssuer();
const member = await issuer.sign();
const guest = await issuer.sign({ roles: ['guest'] });
const app = await buildApp(issuer.publicKey, options, demo ? () => {} : undefined);
let dir: string | undefined;
async function stop() {
  try {
    await app.close();
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}

try {
  const port = await app.listen(demo ? 0 : options.http.port);
  const base = 'http://127.0.0.1:' + port;
  console.log('Drizzle + PGlite  /  ' + (options.redisUrl ? 'Redis' : 'MemoryCache'));
  if (demo) {
    const results = [];
    for (const [label, token, id] of [
      ['Missing token', '', '1'],
      ['Guest', guest, '1'],
      ['Member', member, '1'],
      ['Repeat', member, '1'],
      ['Other account', member, '2'],
    ] as const) {
      const response = await fetch(base + '/users/' + id, {
        headers: token ? { Authorization: 'Bearer ' + token } : {},
      });
      const body = await response.json();
      results.push({
        label,
        status: response.status,
        cache: response.headers.get('x-cache') ?? '-',
        result: body.name ?? body.error,
      });
    }
    console.table(results);
    await stop();
  } else {
    // Keep tokens out of the terminal, shell history and process arguments.
    dir = await mkdtemp(join(tmpdir(), 'yr-users-'));
    for (const [name, token] of Object.entries({ member, guest })) {
      const path = join(dir, name + '.header');
      await writeFile(path, 'Authorization: Bearer ' + token + '\n', { mode: 0o600 });
      console.log(`curl -i -H "@${path}" ${base}/users/1`);
    }
    console.log(`Headers expire in ${jwt.lifetime}s. Restart for new credentials.`);
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, stop);
  }
} catch (error) {
  await stop();
  throw error;
}
