import { readFileSync, writeFileSync } from 'node:fs';
import { checkMedia } from './check-source.ts';

const root = new URL('../../', import.meta.url);
const read = (name: string) => readFileSync(new URL(name, root), 'utf8').trimEnd();

// Each guide starts with a title, a language switch and shared credits above the rule.
export function assetAttribution(english: string, chinese: string) {
  function extract(guide: string) {
    const [header = '', body] = guide.split('\n---\n', 2);
    const credit = header.split('\n\n').slice(2).join('\n\n').trim();
    if (!body?.trim() || !credit.includes('CC0 1.0')) throw new Error('Missing texture attribution or guide');
    return credit;
  }
  const shared = extract(english);
  if (shared !== extract(chinese)) throw new Error('Texture attribution differs between languages');
  return shared;
}

export function notices() {
  function notice(name: string) {
    const path = 'node_modules/' + name;
    const { version, license } = JSON.parse(read(path + '/package.json'));
    const expected = JSON.parse(read('package-lock.json')).packages[path];
    if (version !== expected.version || license !== expected.license)
      throw new Error('Installed package differs from lockfile. Run npm ci --ignore-scripts.');
    return name + ' ' + version + '\n' + read(path + '/LICENSE');
  }
  // These implementations ship inside dependencies, outside the npm dependency graph.
  const earcut = 'Mapbox Earcut 3.0.2 (Three.js)\n' + read('licenses/earcut.txt');
  const limiter = 'async-limiter (adapted by ws)\n' + read('licenses/async-limiter.txt');
  const client = [
    notice('three'),
    earcut,
    'Geometric Tools (ray-to-segment distance adapted in Three.js)\n' + read('licenses/geometric-tools.txt'),
    'LTC (polygonal lights adapted in Three.js)\n' + read('licenses/ltc.txt'),
    'Filament (D_Charlie and V_Neubelt adapted for the Three.js physical lighting shader)\n' +
      read('licenses/filament.txt'),
    'EON diffuse reference implementation (physical lighting in Three.js)\n' + read('licenses/eon.txt'),
    notice('@fontsource/barlow-condensed'),
  ];
  const lan = [notice('ws'), limiter].join('\n\n');
  const attribution = assetAttribution(read('assets/CREDITS.md'), read('assets/CREDITS.zh-CN.md'));
  const browser = [read('LICENSE'), ...client, attribution].join('\n\n') + '\n';
  if (/<\/script/i.test(browser)) throw new Error('Invalid inline license text');
  return { browser, lan, all: [...client, lan, attribution].join('\n\n') + '\n' };
}

export function checkNotice(actual: string, expected: string) {
  if (actual !== expected)
    throw new Error('License text mismatch. Review dependency licenses and run npm run notices.');
}

if (import.meta.main) {
  const { all } = notices();
  checkMedia();
  if (process.argv.includes('--write')) writeFileSync(new URL('THIRD_PARTY.txt', root), all);
  checkNotice(readFileSync(new URL('THIRD_PARTY.txt', root), 'utf8'), all);
  console.log('Dependency notices and reviewed media match.');
}
