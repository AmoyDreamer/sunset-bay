import type { ParserOptions } from 'prettier';
interface MarkdownNode {
  type: string;
  value?: string;
  url?: string;
  alt?: string;
  lang?: string;
  depth?: number;
  ordered?: boolean;
  start?: number;
  checked?: boolean;
  children?: MarkdownNode[];
  position: { start: { line: number }; end: { line: number } };
}
interface Page {
  file: string;
  source: string;
  tree: MarkdownNode & { children: MarkdownNode[] };
  anchors: Map<string, number>;
  targets: Set<string>;
}
interface Context {
  paths: Set<string>;
  pages: Map<string, Page>;
}
type Records = Record<string, Record<string, string>>;
// Read the same Markdown dialect as the formatter. Validation never fetches a URL.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsers } from 'prettier/plugins/markdown';

const root = fileURLToPath(new URL('../../', import.meta.url));
const manifest = 'docs/translations.json';
const template = '.github/pull_request_template.md';
const chineseTemplate = '.github/PULL_REQUEST_TEMPLATE/zh-CN.md';
const form = '.github/ISSUE_TEMPLATE/bug.yml';
const ignored = new Set([
  '.git',
  'node_modules',
  'artifacts',
  'coverage',
  'dist',
  'test-results',
  'playwright-report',
]);
const han = /\p{Script=Han}/u;
const read = (dir: string, file: string) => readFileSync(join(dir, file), 'utf8').replaceAll('\r\n', '\n');
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const english = (file: string) =>
  file === chineseTemplate
    ? template
    : file.replace(/^docs\/zh-CN\//, 'docs/en/').replace(/\.zh-CN(?=\.(?:md|yml)$)/, '');
const chinese = (file: string) =>
  file === template
    ? chineseTemplate
    : file.startsWith('docs/en/')
      ? file.replace('docs/en/', 'docs/zh-CN/')
      : file.replace(/\.(md|yml)$/, '.zh-CN.$1');

function requireDoc(ok: unknown, file: string, problem: string, node?: MarkdownNode) {
  if (!ok) throw new Error(file + (node?.position ? ':' + node.position.start.line : '') + ' — ' + problem);
}

// Index exact path casing even on case-insensitive systems. Never follow symlinks.
function inventory(dir: string, folder = '', paths = new Set<string>()) {
  for (const entry of readdirSync(join(dir, folder), { withFileTypes: true })) {
    if (ignored.has(entry.name) || entry.isSymbolicLink()) continue;
    const name = posix.join(folder, entry.name);
    paths.add(name);
    if (entry.isDirectory()) inventory(dir, name, paths);
  }
  return paths;
}
function* walk(node: MarkdownNode): Generator<MarkdownNode> {
  yield node;
  for (const child of node.children || []) yield* walk(child);
}
function textOf(node: MarkdownNode): string {
  return node.value ?? node.alt ?? (node.children || []).map(textOf).join('');
}
async function parse(file: string, source: string) {
  const options = {
    parser: 'markdown',
    originalText: source,
    filepath: file,
  } as ParserOptions;
  const tree = (await parsers.markdown.parse(source, options)) as Page['tree'];
  const anchors = new Map<string, number>();
  for (const node of walk(tree)) {
    if (node.type === 'heading') {
      const base = textOf(node)
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}_ -]/gu, '')
        .replaceAll(' ', '-');
      let id = base;
      for (let i = 1; anchors.has(id); i++) id = base + '-' + i;
      anchors.set(id, anchors.size);
    }
    requireDoc(
      !['linkReference', 'imageReference', 'definition'].includes(node.type),
      file,
      'use inline Markdown links',
      node,
    );
    if (node.type === 'html')
      requireDoc(!/\b(?:href|src)\s*=/i.test(node.value!), file, 'use Markdown links and images', node);
  }
  return { file, source, tree, anchors, targets: new Set<string>() };
}

function resolveLink(doc: Page, node: MarkdownNode, { paths, pages }: Context) {
  const href = node.url ?? '';
  if (/^https?:\/\//i.test(href)) {
    requireDoc(URL.canParse(href), doc.file, 'invalid external URL', node);
    if (href === 'https://semver.org/lang/zh-CN/' && english(doc.file) !== doc.file)
      return 'https://semver.org/';
    return href;
  }
  let path = '',
    fragment;
  try {
    [path = '', fragment] = href.split('#').map(decodeURIComponent);
  } catch {
    requireDoc(false, doc.file, 'invalid link encoding', node);
  }
  requireDoc(
    href && !/^\/|[:?\\]/.test(path) && href.split('#').length <= 2,
    doc.file,
    'expected a relative link',
    node,
  );
  const target = path
    ? posix.normalize(posix.join(posix.dirname(doc.file), path)).replace(/\/$/, '')
    : doc.file;
  requireDoc(paths.has(target), doc.file, 'missing or out-of-tree link target', node);
  doc.targets.add(target);
  if (pages.has(target) && target !== 'AGENTS.md') {
    requireDoc(
      (english(doc.file) === doc.file) === (english(target) === target),
      doc.file,
      'body link changes language',
      node,
    );
  }
  if (fragment !== undefined) {
    const index = pages.get(target)?.anchors.get(fragment);
    requireDoc(index !== undefined, doc.file, 'missing heading anchor', node);
    return english(target) + '#' + index;
  }
  return english(target);
}

// Compare content units in reading order. Formatting and word order may differ.
// Map localized anchors to heading ordinals so a valid but unrelated link fails too.
function outline(doc: Page, ctx: Context, zh: boolean) {
  const shape = [];
  for (const block of walk(doc.tree)) {
    const { type, depth, ordered, start, checked } = block;
    if (['list', 'listItem', 'table', 'tableRow', 'blockquote', 'thematicBreak'].includes(type))
      shape.push({ type, ordered, start, checked, block });
    if (!['paragraph', 'heading', 'tableCell', 'code'].includes(type)) continue;
    const links = [],
      code = [];
    let prose = '';
    for (const node of walk(block)) {
      if (node.type === 'link' || node.type === 'image') {
        requireDoc(textOf(node).trim(), doc.file, 'empty link label or image description', node);
        links.push([node.type, resolveLink(doc, node, ctx)]);
      }
      if (node.type === 'text' || node.type === 'image') prose += ' ' + textOf(node);
      if (node.type === 'inlineCode' || node.type === 'code') code.push([node.lang, node.value]);
    }
    if (!zh)
      requireDoc(
        !han.test(textOf(block)) && !han.test(prose),
        doc.file,
        'unexpected Chinese prose on English page',
        block,
      );
    if (zh && type === 'heading' && /[a-z]/i.test(prose))
      requireDoc(han.test(prose), doc.file, 'untranslated heading', block);
    if (zh && type === 'paragraph' && /(?:[A-Za-z]{2,}\s+){5}[A-Za-z]{2,}/.test(prose))
      requireDoc(han.test(prose), doc.file, 'untranslated English paragraph on Chinese page', block);
    const numbers = prose.replace(/(\d),(?=\d{3}\b)/g, '$1').match(/\d+(?:\.\d+)*/g) || [];
    shape.push({ type, depth, code, links, numbers: numbers.sort(), block });
  }
  return shape;
}
function compare(en: Page, zh: Page, ctx: Context) {
  const a = outline(en, ctx, false),
    b = outline(zh, ctx, true);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    for (const field of [
      'type',
      'depth',
      'ordered',
      'start',
      'checked',
      'code',
      'links',
      'numbers',
    ] as const) {
      requireDoc(
        JSON.stringify(a[i]?.[field]) === JSON.stringify(b[i]?.[field]),
        en.file,
        field + ' differ from ' + zh.file + ':' + (b[i]?.block.position.start.line ?? 'end'),
        a[i]?.block,
      );
    }
  }
  return { en: hash(en.source), 'zh-CN': hash(zh.source) };
}

function checkSwitch(page: Page, other: string, zh: boolean) {
  const relative = posix.relative(posix.dirname(page.file), other);
  const label = zh
    ? '[English](' + relative + ') · **简体中文**'
    : '**English** · [简体中文](' + relative + ')';
  const [title, nav] = page.tree.children;
  requireDoc(
    title?.depth === 1 &&
      page.tree.children.filter((n) => n.depth === 1).length === 1 &&
      han.test(textOf(title)) === zh,
    page.file,
    'expected a localized title',
  );
  requireDoc(
    page.source.split('\n')[2] === label && nav?.type === 'paragraph' && nav.position.end.line === 3,
    page.file,
    'missing or incorrect language switch',
  );
  page.tree.children.splice(1, 1);
}

async function guides(dir: string, packaged = false) {
  const paths = inventory(dir),
    pages = new Map<string, Page>(),
    records: Records = {};
  const ctx = { paths, pages };
  for (const file of [...paths].sort()) {
    if (!file.endsWith('.md')) continue;
    const source = read(dir, file);
    pages.set(file, await parse(file, source));
  }
  if (!packaged) {
    for (const file of [
      'AGENTS.md',
      template,
      'README.md',
      'CONTRIBUTING.md',
      'SECURITY.md',
      'CHANGELOG.md',
      'docs/README.md',
      'assets/CREDITS.md',
    ])
      requireDoc(pages.has(file), file, 'required document missing');
    outline(pages.get('AGENTS.md')!, ctx, false);
  }
  for (const [file, page] of pages) {
    if (file === 'AGENTS.md') continue;
    const en = english(file),
      zh = chinese(en);
    requireDoc(
      en !== 'AGENTS.md' && (file === en || file === zh) && pages.has(en) && pages.has(zh),
      file,
      'missing translation or invalid pair',
    );
    if (file !== en) continue;
    const other = pages.get(zh)!;
    // GitHub inserts these files directly into the form. Keep navigation in CONTRIBUTING.
    if (en === template) {
      requireDoc(han.test(other.source) && !han.test(page.source), en, 'expected single-language templates');
    } else {
      checkSwitch(page, zh, false);
      checkSwitch(other, en, true);
    }
    records[en] = compare(page, other, ctx);
  }
  if (!packaged) {
    for (const file of pages.keys()) {
      if (file.startsWith('docs/en/') || file.startsWith('docs/zh-CN/')) {
        const index = english(file) === file ? 'docs/README.md' : 'docs/README.zh-CN.md';
        requireDoc(pages.get(index)?.targets.has(file), file, 'missing from documentation index');
      }
    }
  }
  return { ctx, records };
}

function issueForms(dir: string, records: Records) {
  const en = read(dir, form),
    zh = read(dir, chinese(form));
  // Ignore translated labels and prose, retain field IDs, kinds, required flags and option count.
  const schema = (text: string) =>
    text
      .split('\n')
      .filter((line: string) => line && !/^ {8}\S/.test(line))
      .map((line: string) => line.replace(/^(\s*(?:name|label|description): | {10}- ).+$/, '$1'))
      .join('\n');
  requireDoc(
    !han.test(en) &&
      han.test(zh) &&
      en.includes('SECURITY.md') &&
      zh.includes('SECURITY.zh-CN.md') &&
      schema(en) === schema(zh),
    form,
    'inconsistent issue forms',
  );
  records[form] = { en: hash(en), 'zh-CN': hash(zh) };
}

export async function checkPackagedDocs(dir: string, required: readonly string[]) {
  const { records } = await guides(dir, true);
  for (const file of ['assets/CREDITS.md', ...required.map((name: string) => 'docs/en/' + name + '.md')]) {
    requireDoc(Object.hasOwn(records, file), file, 'missing from archive');
  }
}

export async function checkDocs(
  dir = root,
  { sync = [], reviewed = false }: { sync?: string[]; reviewed?: boolean } = {},
) {
  const { ctx, records } = await guides(dir);
  issueForms(dir, records);
  const { scripts } = JSON.parse(read(dir, 'package.json'));
  for (const file of ctx.pages.keys()) {
    for (const [, name] of read(dir, file).matchAll(/\bnpm run ([\w:-]+)/g)) {
      requireDoc(Object.hasOwn(scripts, name!), file, 'undefined npm script');
    }
  }
  const previous = existsSync(join(dir, manifest)) ? JSON.parse(read(dir, manifest)) : {};
  for (const file of sync) {
    requireDoc(
      Object.hasOwn(records, file) || Object.hasOwn(previous, file),
      file,
      'supply the English path of a pair',
    );
    if (previous[file] && records[file]) {
      const changed = ['en', 'zh-CN'].filter((lang) => previous[file][lang] !== records[file]![lang]);
      requireDoc(
        changed.length !== 1 || reviewed,
        file,
        'only one language changed. Review both before using --reviewed',
      );
    }
    if (records[file]) previous[file] = records[file];
    else delete previous[file];
  }
  if (sync.length) {
    requireDoc(!process.env.CI, manifest, 'CI must be read-only');
    const sorted = Object.fromEntries(Object.entries(previous).sort(([a], [b]) => (a < b ? -1 : 1)));
    writeFileSync(join(dir, manifest), JSON.stringify(sorted, null, 2) + '\n');
  }
  const stale = [...new Set([...Object.keys(records), ...Object.keys(previous)])].filter(
    (file) =>
      !records[file] ||
      !previous[file] ||
      ['en', 'zh-CN'].some((lang) => previous[file][lang] !== records[file]![lang]),
  );
  requireDoc(!stale.length, manifest, 'review changed pairs and run npm run docs:sync -- ' + stale.join(' '));
  return Object.keys(records).length;
}

if (import.meta.main) {
  try {
    const args = process.argv.slice(2);
    const sync = args[0] === '--sync';
    const files = args.slice(1).filter((arg) => arg !== '--reviewed');
    requireDoc(!args.length || (sync && files.length), 'docs:sync', 'specify reviewed pairs by English path');
    const count = await checkDocs(root, { sync: files, reviewed: args.includes('--reviewed') });
    console.log(
      'Verified ' + count + ' bilingual pairs, local targets, anchors, examples and review records.',
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Documentation check failed');
    process.exitCode = 1;
  }
}
