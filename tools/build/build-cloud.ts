import { build } from 'esbuild';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import { hostedPage } from './hosted.ts';

const dir = resolve(process.argv[2] || '.', 'dist/server');
const html = await readFile('SunsetBay.html', 'utf8');
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const { content, release } = hostedPage(html, version);
const result = await build({
  entryPoints: ['apps/worker/worker.ts'],
  bundle: true,
  minify: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  charset: 'utf8',
  write: false,
  define: {
    GAME_HTML: JSON.stringify(content),
    GAME_VERSION: JSON.stringify(release.version),
    GAME_SHA256: JSON.stringify(release.sha256),
  },
});
const file = result.outputFiles[0]!.contents;
await mkdir(dir, { recursive: true });
await writeFile(resolve(dir, 'index.js'), file);
console.log('dist/server/index.js ·', file.byteLength, 'bytes · gzip', gzipSync(file).length);
