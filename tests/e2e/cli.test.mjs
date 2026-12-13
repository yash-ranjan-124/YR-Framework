import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  appendFileSync,
  mkdirSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

test('scaffold, generate, validate, compile and run a new project', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'yr-cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let cwd = dir;
  const cli = resolve('dist/cli/index.js');
  const run = (args, success = true) => {
    const res = spawnSync(process.execPath, args, { cwd, encoding: 'utf8' });
    assert.equal(res.status === 0, success, res.stderr + res.stdout);
    return success ? res.stdout : res.stderr;
  };
  run([cli, 'new', '../bad'], false);
  run([cli, 'new', 'demo']);
  run([cli, 'new', 'demo'], false);
  cwd = join(dir, 'demo');
  mkdirSync(join(cwd, 'node_modules'));
  for (const [name, target] of Object.entries({
    yrframework: '.',
    typescript: 'node_modules/typescript',
    '@types': 'node_modules/@types',
  }))
    symlinkSync(resolve(target), join(cwd, 'node_modules', name), 'junction');
  run([cli, 'g', 'module', 'orders']);
  run([cli, 'g', 'module', 'orders'], false);
  for (const kind of ['controller', 'service', 'repository']) run([cli, 'g', kind, 'orders', 'review']);
  run([cli, 'link', 'orders', 'health']);
  assert.match(run([cli, 'graph']), /m_orders --> m_health/);
  run([cli, 'link', 'health', 'orders'], false);
  assert.deepEqual(JSON.parse(run([cli, 'graph', '--json'])).health, []);
  run([cli, 'unlink', 'orders', 'health']);
  run([cli, 'check']);
  run([resolve('node_modules/typescript/bin/tsc')]);
  run(['--test', 'tests/health.test.mjs']);
  const file = join(cwd, 'src/modules/orders/orders.controller.ts');
  const controller = readFileSync(file, 'utf8');
  assert.match(controller, /OrdersController/);
  appendFileSync(file, "\nimport './orders.repository.js';\n");
  assert.match(run([cli, 'check'], false), /Invalid layer import/);
  writeFileSync(file, controller + '\nconst port = process.env.PORT;\n');
  assert.match(run([cli, 'check'], false), /Read process.env in config/);
  for (const expr of ['const {env: vars} = process', "const vars = process['env']"]) {
    writeFileSync(file, controller + '\n' + expr + ';\n');
    assert.match(run([cli, 'check'], false), /Read process.env in config/);
  }
  writeFileSync(file, controller + "\nvoid import('../health/health.service.js');\n");
  assert.match(run([cli, 'check'], false), /Use graph/);
});
