// Preserve CLI arguments for one-off checks. Each project owns its own fixtures.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const [kind, arg, ...extra] = process.argv.slice(2);
const room = kind === 'room';
if (
  extra.length ||
  (room && arg && !['--worker', '--fallback', '--webkit'].includes(arg)) ||
  (!room && kind !== 'render' && kind !== 'solo' && kind !== 'six')
)
  throw new Error('Unknown browser scenario');
const project = room ? (arg?.slice(2) ?? 'lan') : kind;
const run = spawnSync(
  process.execPath,
  [fileURLToPath(import.meta.resolve('@playwright/test/cli')), 'test', '--project=' + project],
  {
    stdio: 'inherit',
    env: { ...process.env, ...(!room && arg ? { BAY_BASELINE: arg } : {}) },
  },
);
if (run.error) throw run.error;
process.exitCode = run.status ?? 1;
