import assert from 'node:assert/strict';

export type Request = (
  path: string,
  method?: 'GET' | 'POST' | 'PATCH',
  body?: object,
  download?: boolean,
) => Promise<unknown>;

// GitHub returns either the asset itself or a short-lived download redirect.
// Never forward authentication to storage or include response bodies in diagnostics.
export function github(token: string): Request {
  assert.ok(token, 'Missing GitHub access');
  return async (path, method = 'GET', body, download = false) => {
    const upload = Buffer.isBuffer(body);
    const base = upload ? 'https://uploads.github.com/' : 'https://api.github.com/';
    const options = { signal: AbortSignal.timeout(45_000), redirect: 'manual' as const };
    let response = await fetch(base + path, {
      ...options,
      method,
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: download ? 'application/octet-stream' : 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2026-03-10',
        'Content-Type': upload ? 'application/octet-stream' : 'application/json',
      },
      ...(body ? { body: upload ? new Uint8Array(body) : JSON.stringify(body) } : {}),
    });
    if (download && response.status === 302) {
      const location = new URL(response.headers.get('location')!);
      assert.ok(
        location.origin === 'https://release-assets.githubusercontent.com' &&
          !location.username &&
          !location.password,
        'Unexpected asset redirect',
      );
      response = await fetch(location, options);
    }
    if (!response.ok) throw new Error('GitHub request failed with HTTP ' + response.status);
    return download ? Buffer.from(await response.arrayBuffer()) : response.json();
  };
}
