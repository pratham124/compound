import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = join(dirname(fileURLToPath(import.meta.url)), 'break-test.mjs');
const dirs = [];

after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function makeFixture(content) {
  const dir = resolve(mkdtempSync(join(tmpdir(), 'break-test-')));

  dirs.push(dir);

  const file = join(dir, 'target.ts');

  writeFileSync(file, content, 'utf8');

  return file;
}

function runBreak(...args) {
  return spawnSync('node', [script, ...args], { encoding: 'utf8' });
}

describe('break-test', () => {
  test('exits 0 and restores exact CRLF bytes when the test catches the break', () => {
    const original = 'export const limit = 10;\r\nexport const ok = true;\r\n';
    const file = makeFixture(original);

    const check = `const s = require('node:fs').readFileSync(${JSON.stringify(file)}, 'utf8'); process.exit(s.includes('limit = 10') ? 0 : 1);`;
    const result = runBreak(file, 'limit = 10', 'limit = 99', '--', 'node', '-e', check);

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /confirmed failure \(exit 1\) and restored/);
    assert.equal(readFileSync(file, 'utf8'), original);
  });

  test('exits 1 and still restores the file when the test passes despite the break', () => {
    const original = 'export const limit = 10;\n';
    const file = makeFixture(original);

    const result = runBreak(
      file,
      'limit = 10',
      'limit = 99',
      '--',
      'node',
      '-e',
      'process.exit(0)',
    );

    assert.equal(result.status, 1);
    assert.match(result.stderr, /test did not catch the break/);
    assert.equal(readFileSync(file, 'utf8'), original);
  });

  test('refuses missing or ambiguous target strings without modifying the file', () => {
    const original = 'const x = 1;\nconst y = 1;\n';
    const file = makeFixture(original);

    const missing = runBreak(file, 'missing', 'x', '--', 'node', '-e', 'process.exit(1)');
    const ambiguous = runBreak(file, '= 1', '= 2', '--', 'node', '-e', 'process.exit(1)');

    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /could not find/);
    assert.equal(ambiguous.status, 2);
    assert.match(ambiguous.stderr, /more than once/);
    assert.equal(readFileSync(file, 'utf8'), original);
  });
});
