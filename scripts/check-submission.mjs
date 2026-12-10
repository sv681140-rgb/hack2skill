import { execSync } from 'node:child_process';

function run(cmd) {
  return execSync(cmd, { encoding: 'utf8' }).trim();
}

try {
  const branches = run('git branch --format="%(refname:short)"')
    .split(/\r?\n/)
    .filter(Boolean);
  const trackedFiles = run('git ls-files').split(/\r?\n/).filter(Boolean);
  const forbidden = trackedFiles.filter(
    (f) =>
      f.startsWith('node_modules/') ||
      f === '.env' ||
      f.startsWith('.env.') && f !== '.env.example' ||
      f.endsWith('.key') ||
      f.endsWith('.pem')
  );

  const countObjects = run('git count-objects -v');
  const sizePackLine = countObjects
    .split(/\r?\n/)
    .find((line) => line.startsWith('size-pack:') || line.startsWith('size:'));
  const sizeKb = Number(
    countObjects
      .split(/\r?\n/)
      .filter((l) => l.startsWith('size:') || l.startsWith('size-pack:'))
      .reduce((sum, l) => sum + Number(l.split(':')[1]?.trim() || 0), 0)
  );
  const sizeMb = (sizeKb / 1024).toFixed(2);

  console.log(`Branches (${branches.length}): ${branches.join(', ') || '(none)'}`);
  console.log(`Tracked files: ${trackedFiles.length}`);
  console.log(`Estimated Git object size: ${sizeMb} MB (${sizePackLine ?? 'loose'})`);

  let hasErrors = false;
  if (branches.length !== 1) {
    console.error('FAIL: Repository must have exactly ONE branch.');
    hasErrors = true;
  }
  if (forbidden.length > 0) {
    console.error(`FAIL: Forbidden files tracked in git: ${forbidden.join(', ')}`);
    hasErrors = true;
  }
  if (sizeKb >= 10 * 1024) {
    console.error(`FAIL: Git repository size (${sizeMb} MB) must be under 10 MB.`);
    hasErrors = true;
  }

  if (hasErrors) {
    process.exit(1);
  }
  console.log('PASS: Git repository satisfies single-branch, hygiene, and <10 MB checks.');
} catch (err) {
  console.error('Unable to inspect git repository:', err instanceof Error ? err.message : err);
  process.exit(1);
}
