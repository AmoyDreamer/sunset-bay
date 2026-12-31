import type { TestContext } from 'vitest';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'vitest';
import { checkDocs, checkPackagedDocs } from '../../tools/checks/check-docs.ts';

import { translate } from '../../modules/localization/i18n.ts';
import { venues } from '../../apps/game/gameplay/interiors.ts';
import { operations } from '../../modules/room/operations.ts';
import { completeBonus, outings } from '../../apps/game/gameplay/outings.ts';
import { episodes } from '../../modules/simulation/plot.ts';
import { destinations } from '../../modules/simulation/sim.ts';

const root = new URL('../../', import.meta.url);
const form = '.github/ISSUE_TEMPLATE/bug.yml';
const pr = '.github/pull_request_template.md';
const prZh = '.github/PULL_REQUEST_TEMPLATE/zh-CN.md';

test('all published documentation pairs match and CI runs the read-only check', async () => {
  assert.ok((await checkDocs()) >= 19);
  const yaml = readFileSync(new URL('.github/workflows/ci.yml', root), 'utf8');
  assert.match(yaml, /run: npm run check:docs\n/);
  assert.doesNotMatch(yaml, /npm run docs:sync/);
});

test('both PR templates separate contributor checks from the post-merge audit', () => {
  for (const [path, locale, heading] of [
    [pr, 'en', 'Maintainers only'],
    [prZh, 'zh-CN', '仅供维护者'],
  ] as const) {
    const template = readFileSync(new URL(path, root), 'utf8');
    const [contributor = '', maintainer] = template.split('## ' + heading + '\n');
    assert.match(contributor, /^- \[ \] .*npm run check:identity/m);
    assert.match(contributor, /^- \[ \] .*npm run check:history/m);
    assert.doesNotMatch(contributor, /check:pulls/);
    const guide = 'docs/' + locale + '/OPEN_SOURCE.md';
    assert.ok(maintainer && maintainer.includes(guide), 'Missing maintainer guide in ' + path);
    assert.doesNotMatch(maintainer, /^- \[ \]/m);
    assert.match(maintainer, /gh api --paginate --slurp.*npm run check:pulls/);
    assert.match(
      readFileSync(new URL(guide, root), 'utf8'),
      /gh api --paginate --slurp .*\| npm run check:pulls/,
    );
  }
});

// Comparing translations alone cannot catch the same mistake in both guides.
// Read the structured entries, leaving the surrounding prose free to change.
function guide(locale: string, name: string) {
  const file = 'docs/' + locale + '/' + name + '.md';
  const text = readFileSync(new URL(file, root), 'utf8');
  const rows = text
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) =>
      line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
  return { file, text, rows };
}

function checkNumber(text: string, expected: number, context: string) {
  const values: string[] = text.replaceAll(',', '').match(/\d+(?:\.\d+)?/g) ?? [];
  assert.ok(values.includes(String(expected)), context + ' should include ' + expected);
}

for (const locale of ['en', 'zh-CN']) {
  const local = (name: string) => translate(locale, name);

  test(locale + ' player and release guides name the archives built for this version', () => {
    const { version } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
    const lan = `sunset-bay-${version}.zip`;
    for (const name of ['PLAY', 'ONLINE', 'RELEASING']) {
      const { file, text } = guide(locale, name);
      const archives = new Set(text.match(/sunset-bay-[\w.-]+\.zip/g));
      const expected = name === 'RELEASING' ? [lan, `sunset-bay-worker-${version}.zip`] : [lan];
      assert.deepEqual(archives, new Set(expected), file + ' archive names');
    }
  });

  test(locale + ' solo and multiplayer guides follow the current story', () => {
    const { version } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
    for (const name of ['PLAY', 'ONLINE']) {
      const { file, text, rows } = guide(locale, name);
      assert.ok(text.split('\n')[0]!.split(/\s+/).includes(version), file + ' version');
      const chapters = rows.filter(([label]) => /^\d{2} /.test(label!));
      assert.deepEqual(
        chapters.map(([label]) => label),
        episodes.map((episode, index) => String(index + 1).padStart(2, '0') + ' ' + local(episode.title)),
        file + ' chapter order and titles',
      );
      episodes.forEach(({ limit }, index) => {
        if (limit) checkNumber(chapters[index]![1]!, limit, file + ' chapter ' + (index + 1));
      });
    }
  });

  test(locale + ' player guide matches map entries, co-op limits and first-clear rewards', () => {
    const { file, text, rows } = guide(locale, 'PLAY');
    for (const place of destinations) {
      const label = local(place.name);
      assert.ok(
        rows.some(([, destination]) => destination === label),
        file + ' destination ' + label,
      );
    }
    for (const outing of outings) {
      const number = String(venues.indexOf(outing) + 1);
      const row = rows.find(([id]) => id === number);
      assert.equal(row?.[1], local(outing.name), file + ' venue ' + number);
      assert.equal(Number(row[3]!.replaceAll(',', '')), outing.reward, file + ' reward ' + number);
    }
    const total = (items: readonly { reward: number }[]) => items.reduce((sum, item) => sum + item.reward, 0);
    checkNumber(text, completeBonus, file + ' stamp bonus');
    checkNumber(text, total(outings) + completeBonus, file + ' venue total');
    checkNumber(text, total(episodes), file + ' story total');
    for (const { title, limit, reward } of Object.values(operations)) {
      const label = local(title);
      const row = rows.find(([activity]) => activity === label);
      assert.ok(row, file + ' activity ' + label);
      checkNumber(row[1]!, limit, file + ' time limit for ' + label);
      checkNumber(row[1]!, reward, file + ' reward for ' + label);
    }
  });
}

// Exercise the real parser and review records in isolation, without touching a checkout.
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'bay-docs-test-'));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const path = (file: string) => join(dir, file);
  const write = (file: string, data: string) => {
    mkdirSync(dirname(path(file)), { recursive: true });
    writeFileSync(path(file), data);
  };
  const read = (file: string) => readFileSync(path(file), 'utf8');
  function edit(file: string, before: string, after: string) {
    const old = read(file);
    assert.ok(old.includes(before));
    write(file, old.replace(before, after));
  }
  write('AGENTS.md', '# Agent instructions\n\nRun npm run build.\n');
  write('package.json', JSON.stringify({ scripts: { build: 'node build.mjs', verify: 'node verify.mjs' } }));
  write('image.jpg', 'fixture');
  write('.github/ISSUE_TEMPLATE/bug.yml', '');
  for (const file of [form, form.replace('.yml', '.zh-CN.yml')])
    copyFileSync(new URL(file, root), path(file));
  write(pr, '## Scope\n\n- [ ] Check\n');
  write(prZh, '## 范围\n\n- [ ] 检查\n');
  for (const base of ['README', 'CONTRIBUTING', 'SECURITY', 'CHANGELOG', 'assets/CREDITS', 'docs/README']) {
    const name = base.split('/').at(-1);
    write(
      base + '.md',
      '# Test\n\n**English** · [简体中文](' + name + '.zh-CN.md)\n\n## Install\n\n## Play\n',
    );
    write(base + '.zh-CN.md', '# 测试\n\n[English](' + name + '.md) · **简体中文**\n\n## 安装\n\n## 游戏\n');
  }
  write(
    'README.md',
    read('README.md') +
      '\n[Build](CONTRIBUTING.md#install) for 6 players.\n\n![Bay](image.jpg)\n\n```sh\nnpm run build\n```\n',
  );
  write(
    'README.zh-CN.md',
    read('README.zh-CN.md') +
      '\n[构建](CONTRIBUTING.zh-CN.md#安装)，支持 6 人。\n\n![海湾](image.jpg)\n\n```sh\nnpm run build\n```\n',
  );
  return { dir, read, write, edit };
}

for (const [reason, file, before, after, problem] of [
  ['one-way switch', 'README.md', '(README.zh-CN.md)', '(SECURITY.zh-CN.md)', /language switch/],
  [
    'wrong language',
    'README.zh-CN.md',
    'CONTRIBUTING.zh-CN.md#安装',
    'CONTRIBUTING.md#install',
    /changes language/,
  ],
  ['missing anchor', 'README.md', '#install', '#absent', /missing heading/],
  ['valid but unrelated section', 'README.zh-CN.md', '#安装', '#游戏', /links differ/],
  ['mis-cased image', 'README.md', 'image.jpg', 'Image.jpg', /missing or out-of-tree/],
  ['escaped path', 'README.md', 'image.jpg', '%2e%2e/image.jpg', /missing or out-of-tree/],
  ['inconsistent limit', 'README.zh-CN.md', '6 人', '7 人', /numbers differ/],
  ['different commands', 'README.md', 'npm run build', 'npm run verify', /code differ/],
  ['undefined command', 'AGENTS.md', 'npm run build', 'npm run gone', /undefined npm/],
  ['uneven heading levels', 'README.md', '## Play', '### Play', /depth differ/],
  [
    'form schema',
    '.github/ISSUE_TEMPLATE/bug.zh-CN.yml',
    'id: version',
    'id: platform',
    /inconsistent issue/,
  ],
  ['mixed PR languages', pr, 'Check', 'Check 检查', /single-language templates/],
  ['untranslated PR template', prZh, '## 范围', '## Scope', /untranslated heading|localized heading/],
  ['missing PR task', prZh, '- [ ] 检查', '检查', /type differ/],
  ['mixed inline labels', 'README.md', 'for 6 players', 'for 6 players `检查`', /Chinese prose/],
  [
    'untranslated prose',
    'README.zh-CN.md',
    '[构建](CONTRIBUTING.zh-CN.md#安装)，支持 6 人。',
    '[Build](CONTRIBUTING.zh-CN.md#安装) to play the game with up to 6 players.',
    /English paragraph/,
  ],
] as const) {
  test('documentation rejects ' + reason, async (t) => {
    const f = fixture(t);
    f.edit(file, before, after);
    await assert.rejects(checkDocs(f.dir), problem);
  });
}

test('new and nested guides need a matching translation', async (t) => {
  const f = fixture(t);
  f.write('docs/en/sub/NEW.md', '# New\n');
  await assert.rejects(checkDocs(f.dir), /missing translation/);
});

test('one-sided prose edits cannot silently refresh the review record', async (t) => {
  const f = fixture(t);
  const file = 'docs/translations.json';
  const stale = JSON.stringify({ 'README.md': { en: 'old', 'zh-CN': 'old' } });
  f.write(file, stale);
  await assert.rejects(checkDocs(f.dir), /review changed pairs/);
  assert.equal(f.read(file), stale);
  const en = createHash('sha256').update(f.read('README.md')).digest('hex');
  f.write(file, JSON.stringify({ 'README.md': { en, 'zh-CN': 'stale' } }));
  await assert.rejects(checkDocs(f.dir, { sync: ['README.md'] }), /only one language/);
});

test('a packaged guide cannot depend on checkout files or omit both versions', async (t) => {
  const f = fixture(t);
  await assert.rejects(checkPackagedDocs(f.dir, ['WORKER']), /missing from archive/);
  f.edit('README.md', 'image.jpg', 'missing.jpg');
  await assert.rejects(checkPackagedDocs(f.dir, []), /missing or out-of-tree/);
});
