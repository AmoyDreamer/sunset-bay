import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'vitest';

const root = new URL('../../', import.meta.url);
const read = (name: string) => readFileSync(new URL(name, root), 'utf8');

test('release metadata and lockfile agree with the project license', () => {
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(pkg.license, 'MIT');
  assert.match(read('LICENSE'), /MIT License/);
  assert.equal(lock.version, pkg.version);
  for (const field of ['name', 'version', 'license', 'dependencies', 'devDependencies', 'engines']) {
    assert.deepEqual(lock.packages[''][field], pkg[field], field);
  }
  assert.ok(read('CHANGELOG.md').includes('## ' + pkg.version));
});

test('each README uses its localized product name and the release title is the tag alone', () => {
  assert.equal(read('README.md').split('\n', 1)[0], '# Sunset Bay');
  assert.equal(read('README.zh-CN.md').split('\n', 1)[0], '# 落日湾');
  assert.ok(read('CHANGELOG.zh-CN.md').includes('## ' + JSON.parse(read('package.json')).version));
  assert.match(read('.github/workflows/ci.yml'), /--title\s+"\$GITHUB_REF_NAME"/);
});

test('the package supplies an English summary and valid topics for GitHub About', () => {
  const { description, keywords } = JSON.parse(read('package.json'));
  assert.equal(description, description.trim());
  assert.match(description, /\bdriving game\b/i);
  assert.doesNotMatch(description, /\p{Script=Han}|[\r\n]/u);
  assert.ok(description.length <= 350);
  assert.ok(Array.isArray(keywords) && keywords.length > 0 && keywords.length <= 20);
  assert.equal(new Set(keywords).size, keywords.length);
  for (const topic of keywords) assert.match(topic, /^[a-z0-9][a-z0-9-]{0,49}$/);
});

test('localized release notes are unique, newest first and match the package version', () => {
  const versions = (file: string) =>
    Array.from(read(file).matchAll(/^## (\d+\.\d+\.\d+)\b/gm), (match) => match[1]!);
  const listed = versions('CHANGELOG.md');
  assert.deepEqual(listed, versions('CHANGELOG.zh-CN.md'));
  assert.equal(listed[0], JSON.parse(read('package.json')).version);
  assert.equal(listed.at(-1), '1.0.0');
  assert.equal(new Set(listed).size, listed.length);
  assert.deepEqual(
    listed,
    [...listed].sort((a, b) => b.localeCompare(a, 'en', { numeric: true })),
  );
});
