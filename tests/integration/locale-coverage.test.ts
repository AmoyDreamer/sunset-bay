import type { Node } from 'typescript/ast';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { API } from 'typescript/sync';
import { isStringLiteralLikeNode, isTemplateLiteralToken } from 'typescript/ast';
import { translate } from '../../modules/localization/i18n.ts';

// Source strings can reach the HUD through data tables as well as t() calls.
// Check literals, including template text, without matching comments or keys
// from the dictionaries themselves.
const root = new URL('../../', import.meta.url);
const exceptions = new Map([
  ['apps/game/render/cars.ts', ['落　日　湾']], // Vehicle plate artwork
  ['apps/game/render/expansion.ts', ['西岸 ', '云港航班']], // Internal scene graph labels
  ['apps/game/ui/shell.ts', ['落日', '湾', '简体中文']], // Split wordmark and language endonym
  ['apps/game/index.html', ['落日', '湾', '简体中文']],
]);
function check(file: string, text: string) {
  if (!/\p{Script=Han}/u.test(text) || exceptions.get(file)?.includes(text)) return;
  assert.notEqual(translate('en', text), text, file + ' is missing an English entry for ' + text);
}

function scan(api: API, file: string, contents: string) {
  const lease = api.createSourceFile(file, contents);
  function visit(node: Node) {
    if (isStringLiteralLikeNode(node) || isTemplateLiteralToken(node)) check(file, node.text);
    node.forEachChild(visit);
  }
  try {
    visit(lease.sourceFile);
  } finally {
    lease.dispose();
  }
}

test('nested TypeScript and template literals cannot bypass translation review', () => {
  const api = new API();
  try {
    for (const text of ["const x: string = '漏译'", 'const x = `漏译${v}`'])
      assert.throws(() => scan(api, 'src/nested/example.ts', text), /missing an English/);
  } finally {
    api.close();
  }
});

test('client literals and online server messages have matching translations', () => {
  const files = ['apps/game', 'modules'].flatMap((folder) =>
    readdirSync(new URL(folder, root), { recursive: true })
      .filter(
        (name) =>
          typeof name === 'string' && /\.m?[jt]s$/.test(name) && !name.startsWith('localization/locales/'),
      )
      .map((name) => folder + '/' + name),
  );
  assert.ok(files.includes('modules/room/hub.ts') && files.length >= 42);
  const api = new API();
  try {
    for (const file of [...files, 'apps/worker/worker.ts'])
      scan(api, file, readFileSync(new URL(file, root), 'utf8'));
  } finally {
    api.close();
  }
});

test('static game labels and accessible names have catalog entries', () => {
  const file = 'apps/game/index.html';
  const html = readFileSync(new URL(file, root), 'utf8');
  for (const [, text, label] of html.matchAll(
    />([^<>]+)(?=<)|(?:aria-label|title|placeholder)="([^"]*)"/gu,
  )) {
    check(file, text! ?? label);
  }
});
