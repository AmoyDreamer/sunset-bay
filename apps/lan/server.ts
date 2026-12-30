import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { pathToFileURL } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { createHub } from '../../modules/room/hub.ts';

// Only needed when the HTML (and its language selector) is unavailable.
// Prefer the highest positive weight and keep browser order for ties.
function recoveryLanguage(header = '') {
  let language = 'zh-CN',
    best = 0;
  for (const entry of header.split(',')) {
    const match = /^(en|zh)(?:-[a-z0-9]+)*(?:\s*;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?$/i.exec(
      entry.trim(),
    );
    if (!match) continue;
    const weight = Number(match[2] ?? 1);
    if (weight > best) {
      best = weight;
      language = match[1]!.toLowerCase() === 'en' ? 'en' : 'zh-CN';
    }
  }
  return language;
}

export function roomServer({
  now,
  page = new URL('./SunsetBay.html', import.meta.url),
}: { now?: () => number; page?: URL } = {}) {
  const hub = createHub(now);
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader(
      'Content-Security-Policy',
      "base-uri 'none'; object-src 'none'; form-action 'none'; frame-ancestors 'none'",
    );
    if (!['/', '/SunsetBay.html'].includes(req.url ?? '')) return res.writeHead(404).end();
    if (!['HEAD', 'GET'].includes(req.method ?? '')) return res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    try {
      const html = await readFile(page);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': html.length });
      res.end(req.method === 'HEAD' ? undefined : html);
    } catch {
      const language = recoveryLanguage(req.headers['accept-language']);
      res
        .writeHead(503, {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Language': language,
          Vary: 'Accept-Language',
        })
        .end(
          language === 'en'
            ? 'Place SunsetBay.html in the same folder as RoomServer.mjs.'
            : '请将 SunsetBay.html 与联机服务器文件放在同一个文件夹中。',
        );
    }
  });
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 10240, perMessageDeflate: false });
  server.on('upgrade', (req, socket, head) => {
    const { origin, host } = req.headers;
    // The offline file opens a loopback socket. "null" alone does not
    // identify that file and must not grant access from another LAN device.
    const loopbackFile =
      origin === 'null' &&
      req.socket.remoteAddress === '127.0.0.1' &&
      host === '127.0.0.1:' + req.socket.localPort;
    if (
      req.url !== '/ws' ||
      !host ||
      req.headers['transfer-encoding'] !== undefined ||
      (req.headers['content-length'] ?? '0') !== '0' ||
      sockets.clients.size >= 128 ||
      (origin !== undefined && !loopbackFile && origin !== 'http://' + host && origin !== 'https://' + host)
    ) {
      socket.once('error', () => socket.destroy());
      return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n', () => socket.destroy());
    }
    sockets.handleUpgrade(req, socket, head, (ws) => {
      const link = hub.connect(
        (msg) => {
          if (ws.readyState !== WebSocket.OPEN) return;
          if (ws.bufferedAmount > 128 * 1024) return ws.terminate();
          ws.send(JSON.stringify(msg));
        },
        () => ws.terminate(),
      );
      ws.on('error', () => ws.terminate());
      ws.on('close', () => link.drop());
      ws.on('message', (bytes, binary) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (binary) return ws.close(1003);
        let msg: unknown;
        try {
          msg = JSON.parse(bytes.toString());
        } catch {
          return ws.close(1007);
        }
        link.receive(msg);
        if (msg && typeof msg === 'object' && 't' in msg && msg.t === 'leave') ws.close(1000);
      });
    });
  });
  const interval = setInterval(hub.tick, 80);
  interval.unref();
  server.once('close', () => {
    clearInterval(interval);
    sockets.close();
  });
  server.maxConnections = 160;
  server.requestTimeout = 10000;
  server.headersTimeout = 8000;
  const close = async () => {
    for (const ws of sockets.clients) ws.terminate();
    await new Promise<void>((done) => server.close(() => done()));
  };
  return { server, close, hub };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 8787);
  const lan = process.argv.includes('--lan');
  const { LC_ALL, LC_MESSAGES, LANG } = process.env;
  const zh = /^zh(?:[_.@-]|$)/i.test(LC_ALL || LC_MESSAGES || LANG || '');
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(zh ? 'PORT 必须是 0 到 65535 之间的整数。' : 'PORT must be an integer from 0 to 65535.');
    process.exit(1);
  }
  const { server, close } = roomServer();
  server.on('error', (e: NodeJS.ErrnoException) => {
    const busy = zh ? '端口已被占用，请更改 PORT。' : 'Port already in use. Set PORT to another value.';
    console.error(e.code === 'EADDRINUSE' ? busy : e.message);
    process.exitCode = 1;
  });
  server.listen(port, lan ? '0.0.0.0' : '127.0.0.1', () => {
    const address = server.address();
    if (!address || typeof address === 'string') return;
    const boundPort = address.port;
    console.log((zh ? '落日湾' : 'Sunset Bay') + '  →  http://127.0.0.1:' + boundPort + '/');
    if (!lan) return;
    console.log(
      zh
        ? '请只在可信网络使用。让朋友打开下方局域网网址，然后按 L 创建或加入房间。'
        : 'Use only on a trusted network. Ask friends to open the LAN address below and press L to host or join.',
    );
    console.log(
      zh
        ? '请保持此窗口开启。按 Ctrl+C 可停止联机服务。'
        : 'Keep this window open. Press Ctrl+C to stop the server.',
    );
    for (const nic of Object.values(networkInterfaces()).flat()) {
      if (nic?.family === 'IPv4' && !nic.internal)
        console.log((zh ? '局域网' : 'LAN') + '  →  http://' + nic.address + ':' + boundPort + '/');
    }
  });
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
}
