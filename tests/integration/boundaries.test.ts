import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { API } from 'typescript/sync';
import { test, expect } from 'vitest';
import { checkImports, projectOf, checkProject } from '../../tools/checks/boundaries.ts';

test('platform-specific modules, re-exports and type imports respect layer boundaries', () => {
  const api = new API();
  try {
    const check = (file: string, code: string) => () => checkImports(api, file, code);
    expect(check('apps/game/main.ts', "import { Color } from 'three'")).not.toThrow();
    expect(check('modules/room/hub.ts', "import type { Point } from '../simulation/sim.ts'")).not.toThrow();
    for (const [file, source] of [
      ['apps/worker/worker.ts', "export {scene} from '../game/main.ts'"],
      ['apps/game/main.ts', "import type {x} from '../lan/server.ts'"],
      ['modules/simulation/sim.ts', "import {x} from '../protocol/datagram.ts'"],
      ['modules/protocol/motion.ts', "import 'node:fs'"],
      ['apps/game/main.ts', "import '../../tests/fixtures/game.ts'"],
      ['apps/game/workers/presence-worker.ts', "import '../main.ts'"],
      ['apps/lan/server.ts', "import 'three'"],
      ['apps/game/main.ts', 'const bad = import(name)'],
    ] as const)
      expect(check(file, source)).toThrow(/Disallowed|static ESM/);
  } finally {
    api.close();
  }
});
test('new files cannot bypass their assigned compiler', () => {
  expect(projectOf('apps/game/workers/presence-worker.ts')).toBe('presence');
  expect(() => projectOf('apps/game/outlier.js')).toThrow(/TypeScript/);
  expect(() => projectOf('unknown/source.ts')).toThrow(/Unclassified/);
  expect(() => checkProject('modules', ['modules/protocol/missing.ts'])).toThrow(/missed/);
});
test('browser, worker and shared TypeScript targets reject foreign globals', (t) => {
  mkdirSync('artifacts', { recursive: true });
  const dir = mkdtempSync(resolve('artifacts', 'bay-platform-'));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const compiler = fileURLToPath(new URL('bin/tsc', import.meta.resolve('typescript/package.json')));
  for (const [project, expression] of [
    ['modules', 'document.title'],
    ['presence', 'window.location'],
    ['game', 'process.argv'],
    ['lan', 'document.title'],
    ['worker', 'document.title'],
  ] as const) {
    writeFileSync(join(dir, 'sample.ts'), expression + ';');
    const config = join(dir, 'tsconfig.json');
    writeFileSync(
      config,
      JSON.stringify({
        extends: resolve('tsconfig.' + project + '.json'),
        include: ['sample.ts'],
        exclude: [],
      }),
    );
    const result = spawnSync(process.execPath, [compiler, '-p', config, '--pretty', 'false'], {
      encoding: 'utf8',
    });
    expect(result.status).not.toBe(0);
    expect(result.stdout).toContain("Cannot find name '" + expression.split('.')[0] + "'");
  }
});
