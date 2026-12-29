import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = join(dirname(fileURLToPath(import.meta.url)), 'check-case-collisions.mjs');
const dirs = [];

after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function check(files, staged = []) {
  const repo = resolve(mkdtempSync(join(tmpdir(), 'case-collision-')));

  dirs.push(repo);
  execFileSync('git', ['init', '-b', 'main'], { cwd: repo, stdio: 'ignore' });

  for (const [path, content] of Object.entries(files)) {
    const full = join(repo, path);

    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }

  for (const path of staged) execFileSync('git', ['add', path], { cwd: repo });

  return spawnSync('node', [script], { cwd: repo, encoding: 'utf8' });
}

describe('check-case-collisions', () => {
  test('fails when a .ts and .tsx file in the same folder share a case-insensitive stem', () => {
    const result = check({
      'apps/mobile/src/workout/PastWorkouts.tsx': 'export const A = 1;\n',
      'apps/mobile/src/workout/pastWorkouts.ts': 'export const a = 1;\n',
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /PastWorkouts\.tsx/);
    assert.match(result.stderr, /pastWorkouts\.ts/);
  });

  test('fails when .test.tsx and .test.ts share a case-insensitive stem', () => {
    const result = check({
      'apps/mobile/src/workout/PastWorkouts.test.tsx': '',
      'apps/mobile/src/workout/pastWorkouts.test.ts': '',
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /PastWorkouts\.test\.tsx/);
    assert.match(result.stderr, /pastWorkouts\.test\.ts/);
  });

  test('passes when distinct stems or different folders share names', () => {
    const result = check({
      'apps/mobile/src/workout/PastWorkoutsView.tsx': '',
      'apps/mobile/src/workout/PastWorkoutsView.test.tsx': '',
      'apps/mobile/src/workout/pastWorkouts.ts': '',
      'apps/mobile/src/workout/pastWorkouts.test.ts': '',
      'apps/mobile/src/other/pastWorkouts.ts': '',
    });

    assert.equal(result.status, 0, result.stderr);
  });

  test('counts staged and untracked files alike', () => {
    const result = check(
      {
        'src/ProteinBar.tsx': '',
        'src/proteinBar.ts': '',
      },
      ['src/ProteinBar.tsx'],
    );

    assert.equal(result.status, 1);
    assert.match(result.stderr, /ProteinBar\.tsx/);
    assert.match(result.stderr, /proteinBar\.ts/);
  });
});
