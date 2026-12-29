// Fails when two files in the same folder collide on case-insensitive filesystems (for example `Foo.tsx` and `foo.ts`,
// or `Foo.test.tsx` and `foo.test.ts`), which causes `tsc` on Windows to drop one file while Linux CI still checks it.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const codeExtension = /\.(tsx?|jsx?|mjs|cjs)$/;

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const tracked = git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0');

// A staged deletion stays in the index while the file is gone from disk.
const files = tracked.filter((file) => file && existsSync(file));

const byPath = new Map();
const byCodeStem = new Map();

for (const file of files) {
  const pathKey = file.toLowerCase();
  const pathGroup = byPath.get(pathKey) ?? [];

  pathGroup.push(file);
  byPath.set(pathKey, pathGroup);

  if (!codeExtension.test(file)) continue;

  const stemKey = file.replace(codeExtension, '').toLowerCase();
  const stemGroup = byCodeStem.get(stemKey) ?? [];

  stemGroup.push(file);
  byCodeStem.set(stemKey, stemGroup);
}

const problems = [];
const reported = new Set();

for (const group of [...byPath.values(), ...byCodeStem.values()]) {
  if (group.length < 2) continue;

  const sorted = [...group].sort((a, b) => a.localeCompare(b));
  const signature = sorted.join('\0');

  if (reported.has(signature)) continue;

  reported.add(signature);
  problems.push(sorted.join(' <-> '));
}

if (problems.length > 0) {
  console.error(
    'Case-insensitive filename collisions (hide files from tsc on Windows while breaking Linux CI):\n' +
      problems.map((p) => `  ${p}`).join('\n') +
      '\nRename one file in each pair so their stems differ even when lowercased.',
  );
  process.exit(1);
}
