import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { hostedPage } from '../build/hosted.ts';
import { isRelease, matchesBuild } from '../../modules/protocol/release.ts';

export type Probe = (url: string, init: RequestInit) => Promise<Response>;
type Options = {
  probe?: Probe;
  wait?: (ms: number) => Promise<void>;
  allowHostScripts?: boolean;
  report?: (message: string) => void;
};

export function parseOrigin(input: string) {
  const raw = input.trim();
  const url = URL.parse(raw);
  // Require a canonical origin. URL parsing alone normalizes away paths and whitespace.
  if (!url || url.protocol !== 'https:' || (raw !== url.origin && raw !== url.origin + '/'))
    throw new Error('Supply a bare HTTPS origin on stdin.');
  return url.origin;
}

// Some platforms append instrumentation to HTML. Make that exception explicit,
// preserve every game byte and never render or log the extra markup.
function samePage(actual: string, expected: string, allowScripts: boolean) {
  if (actual === expected) return true;
  const end = expected.lastIndexOf('</body>');
  const delta = actual.length - expected.length;
  if (!allowScripts || end < 0 || delta <= 0 || delta > 8192) return false;
  const extra = actual.slice(end, end + delta);
  return (
    actual.startsWith(expected.slice(0, end)) &&
    actual.endsWith(expected.slice(end)) &&
    Buffer.byteLength(extra) <= 8192 &&
    /^(?:\s*<script\b[^>]*>(?:(?!<\/?script\b)[\s\S])*<\/script>)+\s*$/i.test(extra)
  );
}

type Build = ReturnType<typeof hostedPage>;

async function validResponse(
  response: Response,
  origin: string,
  path: string,
  build: Build,
  allowHostScripts: boolean,
) {
  if (response.status !== 200 || response.redirected) return false;
  const type = response.headers.get('content-type')?.split(';')[0]?.trim();
  const policy = response.headers.get('cache-control');
  switch (path) {
    case '/favicon.ico': {
      if (type !== 'image/vnd.microsoft.icon' || policy !== 'public, max-age=86400') return false;
      const icon = Buffer.from(await response.arrayBuffer());
      return (
        icon.length > 22 &&
        icon.readUInt32LE(0) === 65536 &&
        icon.readUInt16LE(4) === 1 &&
        icon.readUInt32LE(18) === 22 &&
        icon.readUInt32LE(14) === icon.length - 22
      );
    }
    case '/robots.txt': {
      if (type !== 'text/plain' || policy !== 'no-store') return false;
      const lines = (await response.text()).split(/\r?\n/);
      return lines.includes('User-agent: *') && lines.includes('Sitemap: ' + origin + '/sitemap.xml');
    }
    case '/sitemap.xml': {
      const escaped = origin.replaceAll('&', '&amp;').replaceAll("'", '&apos;').replaceAll('"', '&quot;');
      return (
        type === 'application/xml' &&
        policy === 'no-store' &&
        (await response.text()).includes('<loc>' + escaped + '/</loc>')
      );
    }
    case '/version.json': {
      if (type !== 'application/json' || !matchesBuild(response.headers, build.release)) return false;
      const data: unknown = await response.json();
      return isRelease(data) && matchesBuild(response.headers, data);
    }
    default:
      return (
        type === 'text/html' &&
        matchesBuild(response.headers, build.release) &&
        samePage(await response.text(), build.content, allowHostScripts)
      );
  }
}

export async function checkRollout(
  target: string,
  build: Build,
  { probe = fetch, wait = sleep, allowHostScripts = false, report }: Options = {},
) {
  const origin = parseOrigin(target);
  // Start with the small manifest. Exercise the same HEAD requests as the game.
  const paths = [
    '/version.json',
    '/',
    '/index.html',
    '/?v=' + build.release.version,
    '/favicon.ico',
    '/robots.txt',
    '/sitemap.xml',
  ];
  const attempts = 8;
  const required = 3;
  let streak = 0;
  for (let round = 1; round <= attempts; round++) {
    let failed = '';
    for (const path of paths) {
      try {
        const init: RequestInit = {
          cache: 'no-store',
          redirect: 'error',
          credentials: 'omit',
          signal: AbortSignal.timeout(20000),
          headers: { 'cache-control': 'no-cache, no-store, max-age=0', pragma: 'no-cache' },
        };
        const response = await probe(origin + path, init);
        const ok = await validResponse(response, origin, path, build, allowHostScripts);
        if (!response.bodyUsed) await response.body?.cancel();
        if (ok) {
          if (path !== '/' && path !== '/index.html') continue;
          const head = await probe(origin + path, {
            ...init,
            method: 'HEAD',
            signal: AbortSignal.timeout(20000),
          });
          if (
            head.status === 200 &&
            !head.redirected &&
            !head.body &&
            matchesBuild(head.headers, build.release)
          )
            continue;
          await head.body?.cancel();
        }
      } catch {
        // Network exceptions can include the private origin or response body.
      }
      failed = path;
      break;
    }
    streak = failed ? 0 : streak + 1;
    report?.('Round ' + round + (failed ? ' failed at ' + failed : ' matched ' + streak + '/' + required));
    if (streak === required) return { ready: true, rounds: round };
    if (round < attempts) await wait(30000);
  }
  return { ready: false, rounds: attempts };
}

if (import.meta.main) {
  try {
    const args = process.argv.slice(2);
    if (process.stdin.isTTY || args.some((arg) => arg !== '--allow-host-scripts'))
      throw new Error('Expected piped input');
    const origin = parseOrigin(readFileSync(0, 'utf8'));
    const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
    const page = hostedPage(readFileSync('SunsetBay.html', 'utf8'), version);
    const allowHostScripts = args.includes('--allow-host-scripts');
    console.log(
      'Checking v' + version + (allowHostScripts ? ' with host script allowance' : ' with exact HTML'),
    );
    const result = await checkRollout(origin, page, { allowHostScripts, report: console.log });
    if (!result.ready) process.exitCode = 1;
  } catch {
    console.error('Check the standalone build and pipe a bare HTTPS origin to the command.');
    process.exitCode = 1;
  }
}
