# Saves and multiplayer privacy

**English** · [简体中文](../zh-CN/PRIVACY.md)

This guide describes how the game code handles data. Site operators set their own access log, backup and deletion policies. Check that you trust the site and the friends who invited you before joining.

## Choose how to play

| Mode         | Where data goes                                                                                                                | What to keep in mind                                                                               |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| Offline solo | The page includes all game assets. The browser stores progress and language preferences locally if storage is available        | Check Settings for a warning that progress will last only for this session before closing the page |
| Same browser | Same-origin windows exchange messages over BroadcastChannel and may share saves                                                | Leave the room before closing                                                                      |
| LAN server   | The game sends your nickname, character and vehicle states and other updates to the selected server over WebSocket             | Use a trusted LAN. Keep the plain-text service off the public internet                             |
| Online room  | The browser sends join and sync requests to the current site's same-origin endpoint. Its server maintains temporary room state | Press **L** and choose **Leave room**. When offline, the request may fail to arrive                |

Clearing site data can permanently delete progress. Browsers, ports and ways of opening the page can use separate storage. Deleting local data leaves site logs and copies held by other players intact.

Before updating the game, leave the room and close any extra tabs. Keep the same browser profile and origin (scheme, host and port). For offline play, keep the same file path. Local file storage depends on the browser.

The city notebook keeps hint preferences, observations, replies and encounter progress in the existing `sunset-bay-v1` browser save. It uses illustrated negatives and synthesized cues. It reads no camera or microphone input and sends no journal data to a room. Same-origin tabs can overwrite each other’s saves.

## What teammates and operators can see

- Choose a nickname. Avoid names, phone numbers, account details and addresses. Teammates can see nicknames, in-game locations, vehicles, readiness, races, mission progress and quick messages. There is no free-text chat, voice chat or account registration.
- Anyone with the invitation can try to join. Send it only to the people you want in the room. Codes may appear in browser history and screenshots. Remove the entire link and code from reports. Never share session tokens, packet captures, saves or connection negotiation data.
- By default, the site relays online messages. Direct connections use Cloudflare STUN and exchange WebRTC negotiation data through the site. Peers and network services may learn your network address. Enable this only with trusted room members. See [Direct connections and privacy](ONLINE.md#direct-connections-and-privacy).
- The [reference Worker](../../apps/worker/worker.ts) stores codes, seats, temporary tokens, nicknames, last activity, sync data and on-demand negotiation details in the database. Valid leave requests delete the seat row. A temporary flag records whether the page relies on the main thread for updates. Other players do not receive this flag. Without an update the player appears offline after 7.8 seconds, or 13 seconds when that flag is set. The seat expires 24 seconds after the last update. Creating or joining a room triggers cleanup of expired rows. Some sync requests also trigger cleanup. Without further requests, records can persist longer. Expiration leaves backups, logs and shared state on other seats intact.

## Operations and feedback

When self-hosting, define retention and deletion for access logs, room tables, backups and error monitoring separately. Limit operator privileges. Avoid logging bodies, tokens and identifiable connection details. Tell players which hosting services you use and how to contact you about privacy. Direct deletion requests to the actual site operator.

Follow the [security reporting guide](../../SECURITY.md) to contact maintainers about privacy concerns. Use fictional rooms and test data in public reports.
