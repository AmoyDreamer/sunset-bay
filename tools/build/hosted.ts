import { createHash } from 'node:crypto';
import { validVersion, type Release } from '../../modules/protocol/release.ts';

// Hash the standalone file before adding the hosted-mode marker. Operators can
// verify it independently against the offline release, even behind a proxy.
export function hostedPage(html: string, version: string): { content: string; release: Release } {
  const versions = [...html.matchAll(/data-version="([^"]+)"/g)];
  if (!validVersion(version) || versions.length !== 1 || versions[0]![1] !== version)
    throw new Error('Stale game version. Rebuild the page before bundling the Worker.');
  const marker = '<meta name="bay-live" content="1">';
  if (!html.includes('<head>') || html.includes('<meta name="bay-live"'))
    throw new Error('Expected the standalone game');
  return {
    content: html.replace('<head>', '<head>' + marker),
    release: { version, sha256: createHash('sha256').update(html).digest('hex') },
  };
}
