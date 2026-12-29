import { isRelease, matchesBuild, validVersion } from '../../../modules/protocol/release.ts';
import { t } from './locale.ts';

type Requester = (path: string, init: RequestInit) => Promise<Response>;

// Only suggest a refresh after the manifest and both playable paths agree.
// There is no automatic reload, including when a player is in a room.
export async function checkForUpdate(current: string, request: Requester = fetch) {
  if (!validVersion(current)) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  const init: RequestInit = {
    cache: 'no-store',
    mode: 'same-origin',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal: controller.signal,
  };
  try {
    const manifest = await request('/version.json', init);
    if (manifest.status !== 200 || manifest.redirected) return null;
    const build: unknown = await manifest.json();
    if (!isRelease(build) || !matchesBuild(manifest.headers, build)) return null;
    if (build.version === current) return current;
    const installed = current.split('.').map(Number);
    const offered = build.version.split('.').map(Number);
    const first = offered.findIndex((part, index) => part !== installed[index]);
    if (offered[first]! < installed[first]!) return null;
    const pages = await Promise.all(
      ['/', '/index.html'].map((path) => request(path, { ...init, method: 'HEAD' })),
    );
    return pages.every((page) => page.status === 200 && !page.redirected && matchesBuild(page.headers, build))
      ? build.version
      : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
}

export function updateSettings() {
  const current = document.querySelector<HTMLElement>('#menu [data-version]')?.dataset.version;
  if (
    !validVersion(current) ||
    !document.querySelector('meta[name="bay-live"]') ||
    !/^https?:$/.test(location.protocol)
  )
    return;
  // Retain one row across settings redraws, including language changes during a request.
  const row = document.createElement('div');
  row.className = 'row';
  const status = document.createElement('p');
  status.id = 'updateStatus';
  status.setAttribute('role', 'status');
  const button = document.createElement('button');
  button.id = 'checkUpdate';
  button.className = 'soft';
  row.append(status, button);
  let version: string | null = null;
  let checked = -Infinity;
  function render() {
    button.textContent = t('检查更新');
    status.textContent = button.disabled
      ? t('正在检查更新…')
      : !version
        ? t('暂时无法确认版本，请稍后重试。')
        : version === current
          ? t('当前版本与服务器一致。')
          : t('新版本 v{version} 已就绪。请在结束游戏并退出房间后刷新页面。', { version });
  }
  const check = async () => {
    if (button.disabled) return;
    button.disabled = true;
    render();
    version = await checkForUpdate(current);
    checked = performance.now();
    button.disabled = false;
    render();
  };
  button.onclick = check;
  return (panel: HTMLElement) => {
    panel.prepend(row);
    if (!button.disabled && performance.now() - checked >= 300_000) void check();
    else render();
  };
}
