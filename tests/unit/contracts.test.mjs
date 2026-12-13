import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
test('public types infer provider contracts and validated output', () => {
  const result = spawnSync(
    process.execPath,
    [
      'node_modules/typescript/bin/tsc',
      '--ignoreConfig',
      '--strict',
      '--noEmit',
      '--types',
      'node',
      '--target',
      'es2023',
      '--module',
      'nodenext',
      'tests/contracts.ts',
    ],
    { encoding: 'utf8' },
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
});
