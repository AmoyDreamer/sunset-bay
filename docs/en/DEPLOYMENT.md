# Self-host Sunset Bay

**English** · [简体中文](../zh-CN/DEPLOYMENT.md)

Run the same game offline, on a LAN or on your own HTTPS site. Online rooms use the origin of the page you open, including its scheme, host and port. Builds need no domain, database ID or production credentials.

## Run locally first

Building from source requires Node.js 26 and npm. Run these commands at the repository root.

```sh
npm run check:source
npm ci --ignore-scripts
npm run build
```

- **Offline solo.** Open `SunsetBay.html` in a WebGL 2 browser. No server required.
- **Local rooms.** Run `npm start`, open <http://127.0.0.1:8787/> in two windows, press **L** and choose **LAN server**. Host in one and join with the six-character code in the other. The same process serves the page and `/ws`.
- **Trusted LAN.** If the local game server is running, stop it with **Ctrl+C** first. Run `npm run lan` and have everyone open the same LAN address shown in the terminal. Keep the unencrypted HTTP and WebSocket service off the public internet.

With a LAN release archive, unzip it and follow the [multiplayer guide](ONLINE.md) without installing npm dependencies. Current builds include `scripts/check-lan.mjs`. Run `node scripts/check-lan.mjs` in the extracted directory to check the page, two players joining and co-op story sync over loopback. The check stops the service when finished.

## Validate online mode locally

The following steps test the page, rooms and migrations on your machine using the bundled Worker and an in-memory SQLite database. Install the matching Chromium build before the first browser test. Installing dependencies and Chromium may require downloads. The tests need no cloud account or production database.

```sh
npm run verify
npx playwright install --only-shell chromium
npm run test:room -- --worker
```

`npm run cloud` rebuilds the game page and generates `dist/server/index.js`. It embeds a copy of the page with the `bay-live` marker in the [Worker](../../apps/worker/worker.ts) without uploading files. Static hosting of the root `SunsetBay.html` alone cannot provide online rooms.

## Connect your own site

Worker ZIPs built from the current main branch include [deployment instructions and a self-test](WORKER.md). Extract into an empty folder and run `node scripts/check-worker.mjs` to verify multiplayer without a checkout, dependency directory or cloud account. Before continuing, confirm exit code `0` and a line starting with `✓ Packaged Worker`.

Use a platform supporting ES module Workers and D1 bindings. Worker release packages include the entry point and migrations. Check quotas, request limits and backups first and use an isolated test environment.

1. Prepare a dedicated D1 database. On a new database apply [0000_players.sql](../../drizzle/0000_players.sql), [0001_city.sql](../../drizzle/0001_city.sql) and [0002_presence.sql](../../drizzle/0002_presence.sql) in order. For an existing database, back it up, check migration history and apply only missing scripts. Use `PRAGMA table_info(bay_players)` to confirm that the table includes `city`, `crew`, `direct`, `signals` and `main_thread`.
2. Bind the database as `DB` on your platform so the Worker can use `env.DB`. Separate test and production databases. Keep accounts, instance IDs, domain routes and deployment credentials outside this repository.
3. Use `dist/server/index.js` as the ES module entry point. Route `GET` and `HEAD` for `/`, `/index.html`, `/version.json`, `/favicon.ico`, `/robots.txt` and `/sitemap.xml` plus `POST /api/room` to the same Worker. Preserve the method, JSON body, `Content-Type` and `X-Bay` through any reverse proxy. Serve `/api/room` directly. The game rejects redirects and sends no cookies with room requests. Use the room ticket for seat operations.
4. Open the site, press **L** and choose **Online room**. Append `#online` to the site root to open the lobby directly. Invitations use `location.origin` and the room code. Both regular sync and background keepalives use `/api/room` on the current site. Changing domains requires no rebuild. Independent databases have separate rooms and browsers store progress by origin.

## Verify a rollout

Deploy the embedded page and service together. Honor `Cache-Control: no-store` and `CDN-Cache-Control: no-store` on game pages, the manifest, crawler files, room responses and errors. Remove any conflicting proxy rules and clear old cached entries if necessary. Only `/favicon.ico` uses `public, max-age=86400`. The sitemap lists the site root and derives its origin from the request. Preserve `X-Bay-Version` and `X-Bay-SHA256` on both page aliases and the manifest. The digest identifies the standalone HTML before adding the hosting marker. A query string cannot select a Worker version.

At `/version.json`, the Worker returns `version` and `sha256`. Match the version against `package.json` and the digest against the verified standalone file.

After an authorized deployment, run the following check from the corresponding checkout with the verified `SunsetBay.html` at its root. Set `BAY_ORIGIN` privately in your local shell to the HTTPS origin, excluding credentials, paths, queries and fragments. Check traffic and request allowances first. The check makes up to 72 read-only requests. It never accesses rooms or follows redirects.

```sh
printf '%s\n' "$BAY_ORIGIN" | npm run check:rollout
```

The checker reads the manifest, compares the complete game at `/`, `/index.html` and `/?v=…`, and checks the icon and crawler files. For `/` and `/index.html`, it also checks `HEAD` response headers as the client does before offering an update. Each request times out after 20 seconds. The checker requires 3 consecutive successful rounds separated by 30 seconds, up to 8 rounds. Any mismatch resets the count. Exact HTML comparison is the default. If your platform appends reviewed scripts immediately before `</body>`, use `npm run check:rollout -- --allow-host-scripts` with the same input. This allows up to 8192 extra bytes there without verifying those scripts.

A nonzero exit leaves the rollout unconfirmed. Check the deployed code, runtime variables, response headers and proxy rules. A pass covers only the sampled route. Repeat from other networks when available and test a room. Players can finish their session before leaving the room and refreshing, or return on their next visit.

For a rollback, restore the previously verified Worker and its site configuration. Check the result using the matching source and procedure.

## Before going live

- Preserve the browser’s `Origin` header and the external scheme, host and port through proxies. The room endpoint expects `application/json`. Requests sent by the game must come from the same origin. Clients outside a browser may omit the origin header, so configure access controls, capacity and usage limits separately. The default relay needs no third-party peer service. Only players opting into direct connections use external STUN.

- Select Chinese and English in separate browser contexts. Have the host copy the invite and verify that its scheme, host and port match the page. Join, ready up, enter a co-op story together and leave in turn. Keep invites, session credentials and real site addresses out of the repository and CI logs.
- If Online room is missing, confirm that the Worker served the page with `meta[name="bay-live"]`. If hosting fails, check the request path, `DB` binding and migration history first. Record only status codes and essential steps when debugging.
- `npm run verify` checks for deployment addresses. `npm run release:pack` also checks current packages and requires `zip` and `unzip`. Repeat with `npm run check:deployment -- --release`. Review tags, attachments and workflow logs separately. See [Releases and rollback](RELEASING.md).
