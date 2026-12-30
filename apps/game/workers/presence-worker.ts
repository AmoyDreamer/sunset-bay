// Classic worker embedded in the single-file build. Ordinary play never
// issues a request here. Only bridge a short pause of the page event loop.
const interval = 2400,
  maxSilence = 14000;
let lastTick: number,
  timer: number,
  url = '',
  body = '',
  pending = false;
self.onmessage = ({ data }: MessageEvent<unknown>) => {
  if (data) {
    if (typeof data !== 'object' || !('origin' in data) || !('code' in data) || !('token' in data)) return;
    const { origin, code, token } = data;
    if (typeof origin !== 'string' || typeof code !== 'string' || typeof token !== 'string') return;
    url = origin + '/api/room';
    body = JSON.stringify({ t: 'sync', presence: true, code, token });
  }
  if (!url) return;
  lastTick = performance.now();
  clearTimeout(timer);
  timer = setTimeout(pulse, interval);
};
async function pulse() {
  if (performance.now() - lastTick >= maxSilence) return;
  timer = setTimeout(pulse, interval);
  if (pending) return;
  pending = true;
  try {
    await fetch(url, {
      method: 'POST',
      mode: 'same-origin',
      credentials: 'omit',
      referrerPolicy: 'origin',
      headers: { 'Content-Type': 'application/json', 'X-Bay': '5' },
      body,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    // The normal transport owns retries, errors and reconnects.
  } finally {
    pending = false;
  }
}
