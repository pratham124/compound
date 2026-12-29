// Applies a temporary single-occurrence replacement to a file, runs a test command, confirms it fails (non-zero exit),
// and always restores the exact original bytes — avoiding CRLF-broken sed/python scripts and leaked edits.
// Usage: node scripts/break-test.mjs <file> <find> <replace> -- <command...>
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const usage = 'Usage: node scripts/break-test.mjs <file> <find> <replace> -- <command...>';

const args = process.argv.slice(2);
const sep = args.indexOf('--');

if (sep !== 3 || sep + 1 >= args.length) {
  console.error(usage);
  process.exit(2);
}

const [file, find, replace] = args.slice(0, 3);
const [command, ...commandArgs] = args.slice(sep + 1);

if (!find) {
  console.error('break-test: <find> must be non-empty.');
  process.exit(2);
}

const originalBytes = readFileSync(file);
const originalText = originalBytes.toString('utf8');
const firstIndex = originalText.indexOf(find);

if (firstIndex === -1) {
  console.error(`break-test: could not find target string in ${file}.`);
  process.exit(2);
}

if (originalText.indexOf(find, firstIndex + find.length) !== -1) {
  console.error(
    `break-test: target string matched more than once in ${file}; pass a unique substring.`,
  );
  process.exit(2);
}

const brokenText =
  originalText.slice(0, firstIndex) + replace + originalText.slice(firstIndex + find.length);

let result;

try {
  writeFileSync(file, brokenText, 'utf8');
  result = spawnSync(command, commandArgs, { stdio: 'inherit' });

  // Windows .cmd shims (pnpm, npx) cannot be spawned directly without cmd.exe.
  if (result.error?.code === 'ENOENT' && process.platform === 'win32') {
    result = spawnSync('cmd.exe', ['/d', '/s', '/c', command, ...commandArgs], {
      stdio: 'inherit',
    });
  }
} finally {
  writeFileSync(file, originalBytes);
}

if (result.error) {
  console.error(`break-test: failed to run ${command}: ${result.error.message}`);
  process.exit(2);
}

if (result.status === 0) {
  console.error(
    `break-test: command exited 0 despite breaking ${file} (test did not catch the break).`,
  );
  process.exit(1);
}

console.log(
  `break-test: confirmed failure (exit ${result.status ?? 'signal'}) and restored ${file}.`,
);
