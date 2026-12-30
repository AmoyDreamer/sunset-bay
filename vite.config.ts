import { transformSync } from 'esbuild';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ShaderChunk } from 'three';
import { defineConfig } from 'vite';
import { notices } from './tools/checks/notices.ts';

const entry = 'apps/game/main.ts';
const worker = 'apps/game/workers/presence-worker.ts';
const read = (name: string) => readFileSync(name, 'utf8');
const game = (name: string) => read('apps/game/' + name);
const version: string = JSON.parse(read('package.json')).version;
const binary = (name: string) => readFileSync(name, 'base64');
const font = 'node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-800-italic.woff2';

// Drop dormant implementations from the distributable, not just the active GPU programs.
// Keep the include keys and fail at shader compilation if a future material enables one.
export function filterShaders(code: string) {
  const unused = {
    dithering_pars_fragment: 'DITHERING',
    dithering_fragment: 'DITHERING',
    transmission_pars_fragment: 'USE_TRANSMISSION',
    transmission_fragment: 'USE_TRANSMISSION',
    tonemapping_pars_fragment: 'TONE_MAPPING',
  } as const;
  for (const name of Object.keys(unused) as (keyof typeof unused)[]) {
    const chunk = ShaderChunk[name];
    const literal = JSON.stringify(chunk);
    if (!chunk || code.indexOf(literal) < 0 || code.indexOf(literal) !== code.lastIndexOf(literal))
      throw new Error('Review Three.js shader distribution: ' + name);
    const guard =
      '#ifdef ' + unused[name] + '\n#error Review shader provenance before enabling ' + name + '\n#endif';
    code = code.replace(literal, JSON.stringify(guard));
  }
  return code;
}

// file:// cannot rely on module loading, an HTTP server, or a public directory.
export function gamePage(script?: string) {
  return game('index.html')
    .replace('BUILD_VERSION', version)
    .replace('/*CSS*/', () => game('style.css').replace('FONT0', () => binary(font)))
    .replace('<script>/*GAME*/</script>', () =>
      script === undefined
        ? '<script type="module" src="/main.ts"></script>'
        : '<script>' + script.replace(/<\/script/gi, '<\\/script') + '</script>',
    )
    .replace('LICENSES', () => notices().browser);
}

export default defineConfig({
  root: resolve('apps/game'),
  define: { BAY_FIELD_BUILD: '""' },
  envDir: false,
  publicDir: false,
  server: {
    host: '127.0.0.1',
    fs: { allow: [process.cwd()] },
    proxy: { '/ws': { target: 'ws://127.0.0.1:8787', ws: true }, '/api/room': 'http://127.0.0.1:8787' },
  },
  plugins: [
    {
      name: 'bay-page',
      transformIndexHtml: { order: 'pre', handler: () => gamePage() },
      transform(code, id) {
        if (id === resolve('node_modules/three/build/three.module.js')) return filterShaders(code);
        if (id === resolve(entry)) {
          return code
            .replace('BAY_SKY_TEXTURE', () => 'data:image/jpeg;base64,' + binary('assets/sky.jpg'))
            .replace('BAY_ROAD_TEXTURE', () => 'data:image/jpeg;base64,' + binary('assets/road.jpg'));
        }
        if (id === resolve('apps/game/network/internet.ts'))
          return code.replace('globalThis.BAY_PRESENCE_WORKER', () =>
            JSON.stringify(transformSync(read(worker), { loader: 'ts', target: 'es2020' }).code),
          );
      },
      configureServer(server) {
        server.watcher.add([resolve(worker), resolve('assets'), resolve('apps/game/style.css')]);
      },
      handleHotUpdate({ server }) {
        // A reload terminates audio, GL, network and animation resources as one unit.
        server.ws.send({ type: 'full-reload' });
        return [];
      },
    },
  ],
  build: {
    write: false,
    target: 'es2020',
    minify: 'oxc',
    sourcemap: false,
    lib: { entry: resolve(entry), name: 'BayGame', formats: ['iife'] },
    rolldownOptions: { output: { codeSplitting: false } },
  },
});
