# Run the multiplayer service independently

**English** · [简体中文](../zh-CN/WORKER.md)

This archive contains the page, server entry point, database migrations, licenses and a local self-test. It works without a checkout or access to the original operator’s account or database.

## Verify locally first

Download `SHA256SUMS` from the same release and compare the ZIP’s SHA-256 digest with the entry for its filename. Extract the ZIP into an empty folder. Run the following command there with Node.js 24.

```sh
node scripts/check-worker.mjs
```

Require both exit code `0` and a line starting with `✓ Packaged Worker`. If the command exits silently or reports a missing migration, stop before deploying. Verify the digest and extract the whole ZIP into an empty directory again.

The self-test requires no additional packages or network service. It applies the included migrations to an in-memory SQLite database, loads the Worker and checks same-origin requests, two players joining, five relay checkpoints and both departures. Test data disappears when the process exits. Cloud quotas, routing and real database performance require separate checks.

The self-test also checks the page, version manifest, SHA-256 digest and auxiliary files. The digest identifies the original standalone HTML before the hosting marker is added.

## Connect an independent site

1. Choose a platform that supports ES module Workers and D1 bindings. Review free allowances, spending limits and backups before provisioning resources or deploying. The local self-test does not create or use cloud resources.
2. On a separate empty database apply [0000_players.sql](../../drizzle/0000_players.sql), [0001_city.sql](../../drizzle/0001_city.sql) and [0002_presence.sql](../../drizzle/0002_presence.sql) in order. Back up existing databases and check migration history first to avoid duplicate columns. Use `PRAGMA table_info(bay_players)` to verify `city`, `crew`, `direct`, `signals` and `main_thread`.
3. Bind your database as `DB`. Configure only `dist/server/index.js` as the ES module entry. It embeds the page. Keep other files for local operations and licensing. Keep test scripts and database configuration private.
4. Route `GET` and `HEAD` for `/`, `/index.html`, `/version.json`, `/favicon.ico`, `/robots.txt` and `/sitemap.xml` plus `POST /api/room` to the same Worker over HTTPS. Preserve the external scheme, host, port, `Origin`, `Content-Type`, `X-Bay` and the response headers `X-Bay-Version` and `X-Bay-SHA256`. Only the icon can be cached, for 1 day. Disable proxy error caching. Keep bodies, codes and credentials out of logs. Serve `/api/room` directly. The game rejects redirects and omits cookies on room requests.
5. Open the site in two separate browser sessions. In one, press **L**, choose **Online room**, create a room and copy the invitation. Check its scheme, host and port against the page. In the other session, open the invitation, join and select **Ready up**. Have the host select **Start co-op story**. Confirm both players enter the same chapter, then leave in turn. The default relay uses the same origin. Optional direct connections use external STUN and can expose network addresses to peers.
6. On failure check paths, runtime variables, bindings and migrations first. Confirm database compatibility before reverting to a verified Worker and retain backups. Restore its site configuration and use that version’s verification procedure.

## Verify the deployment

Check `/version.json`, `/` and `/index.html` for 3 consecutive rounds, 30 seconds apart. Confirm that the manifest’s `version` matches the release and `sha256` matches the standalone game. For all three responses and for `HEAD` requests to both pages, verify `X-Bay-Version`, `X-Bay-SHA256` and `Cache-Control: no-store`. Check different networks when available.

The project’s MIT license covers the migrations and server. Retain `LICENSE`, `THIRD_PARTY.txt` and the page’s third-party licenses when distributing.
