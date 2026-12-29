import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  catalogs,
  createLocaleState,
  detectLocale,
  preferenceKey,
  translate,
} from '../../modules/localization/i18n.ts';
import { episodes, finales } from '../../modules/simulation/plot.ts';
import { venues } from '../../apps/game/gameplay/interiors.ts';
import { cars, landmarks, missions } from '../../modules/simulation/sim.ts';
import { operations } from '../../modules/room/operations.ts';

test('the first supported browser preference wins, with a Simplified Chinese fallback', () => {
  assert.equal(detectLocale(['de-DE', 'EN-gb', 'zh-Hans']), 'en');
  assert.equal(detectLocale(['zh-Hant-TW', 'en-US']), 'zh-CN');
  assert.equal(detectLocale(['en_AU']), 'en');
  assert.equal(detectLocale(['es', '', null, 'english']), 'zh-CN');
  assert.equal(detectLocale(), 'zh-CN');
});

test('explicit choice survives restart, auto resumes live detection and saves stay untouched', () => {
  let languages = ['zh-CN'];
  const saved = new Map([
    ['sunset-bay-v1', 'progress'],
    [preferenceKey, 'invalid'],
  ]);
  const storage = {
    getItem: (key: string) => saved.get(key),
    setItem: (key: string, value: string) => saved.set(key, value),
    removeItem: (key: string) => saved.delete(key),
  };
  const open = () => createLocaleState(() => languages, storage);
  const first = open();
  assert.equal(first.preference(), 'auto');
  assert.equal(first.setLocale('en'), true);
  assert.equal(first.setLocale('invalid'), false);
  const second = open();
  assert.equal(second.preference(), 'en');
  assert.equal(second.locale(), 'en');
  const seen: string[] = [];
  const unsubscribe = second.onLocaleChange((language) => seen.push(language));
  second.refresh();
  assert.equal(second.locale(), 'en');
  second.setLocale('auto');
  languages = ['en-US'];
  second.refresh();
  unsubscribe();
  languages = ['zh'];
  second.refresh();
  assert.deepEqual(seen, ['zh-CN', 'en']);
  assert.equal(first.locale(), 'en');
  assert.equal(open().preference(), 'auto');
  assert.deepEqual([...saved], [['sunset-bay-v1', 'progress']]);
});

test('blocked storage still permits switching for this visit', () => {
  function blocked(): never {
    throw new Error('Storage disabled');
  }
  const state = createLocaleState(() => ['en-GB'], {
    getItem: blocked,
    setItem: blocked,
    removeItem: blocked,
  });
  assert.equal(state.locale(), 'en');
  assert.equal(state.setLocale('zh-CN'), false);
  assert.equal(state.locale(), 'zh-CN');
  assert.equal(state.setLocale('auto'), false);
  assert.equal(state.locale(), 'en');
});

test('placeholders are literal, single-pass values and unknown messages fall back to source', () => {
  const source = '{name} 已加入海湾';
  const name = '落日湾 $& {name}';
  assert.equal(translate('en', source, { name }), name + ' joined Sunset Bay');
  assert.equal(translate('zh-CN', source, { name }), name + ' 已加入海湾');
  assert.equal(translate('en', '未知 {x}', { x: 0 }), '未知 0');
  assert.equal(translate('en', 'constructor'), 'constructor');
  assert.equal(translate('en', '{constructor}', {}), '{constructor}');
});

const han = /\p{Script=Han}/u;
test('each source belongs to one catalog and keeps all named placeholders', () => {
  const seen = new Set();
  const tokens = (s: string) => (s.match(/\{[a-zA-Z]\w*\}/g) ?? []).sort();
  for (const catalog of Object.values(catalogs)) {
    for (const [source, target] of Object.entries(catalog)) {
      assert.ok(!seen.has(source), 'Ambiguous entry: ' + source);
      seen.add(source);
      assert.ok(target.trim(), source);
      assert.doesNotMatch(target, han, source);
      assert.deepEqual(tokens(target), tokens(source), source);
      assert.equal(translate('en', source), target);
      assert.equal(translate('zh-CN', source), source);
    }
  }
});

test('story including both endings, venues, cars, landmarks and mission definitions have English text', () => {
  function check(value: unknown) {
    if (typeof value === 'string' && han.test(value)) {
      assert.doesNotMatch(translate('en', value), han, value);
    } else if (value && typeof value === 'object') {
      Object.values(value).forEach(check);
    }
  }
  check({ episodes, finales, venues, cars, landmarks, missions, operations });
});
