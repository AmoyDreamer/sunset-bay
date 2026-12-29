# Sunset Bay 1.0.0 · Beyond the Coast | Multiplayer guide

**English** · [简体中文](../zh-CN/ONLINE.md)

[Controls and six-chapter walkthrough](PLAY.md)

Each room holds up to **6 players**. You can create a room before your friends arrive. With **2 or more players**, play the story together, race in Airport Relay, restore power or enter Coastal Sprint. You need no account. Everyone should use the same version and connection mode. A code works only on the corresponding service or browser.

**Mixed-language teams.** Each player, including the host, can choose Simplified Chinese or English. Press **L** and use the globe at the top right. Room codes and names stay unchanged. Dialogue, quick messages, objectives and results appear in your language. Switching preserves membership and readiness.

**Updates during play.** Compare versions in the pause menu before hosting. You can finish the session together. Leave the room before refreshing or open the site again next time. For LAN play, update the page and server together.

| Where you are                      | Mode         | How to start                                                                                  |
| ---------------------------------- | ------------ | --------------------------------------------------------------------------------------------- |
| Different networks                 | Online room  | Open the same HTTPS game site or a friend's invite link                                       |
| One trusted LAN                    | LAN server   | Run the multiplayer package on one computer. Everyone opens the address shown in its terminal |
| Two windows in one browser profile | Same browser | Open the same page twice and keep the host window open                                        |

## Meet online

Ask the host or operator for the game URL. Invites use the current site. Separate databases have independent rooms. The offline file alone has no Online room option.

1. Press **L** or tap the multiplayer icon at the top right. Choose **Online room**. Enter a nickname of 1 to 14 characters using letters, numbers, spaces, hyphens or underscores. It cannot consist entirely of spaces.
2. One player selects **Create room**, then **Copy invite link**. Friends open the link, check their nickname and the prefilled six-character code, then choose **Join room**. If the browser copies only the code or blocks copying, send the code from the lobby. Your friends can enter it on the same site.
3. Choose **Resume** to explore. Press **F** outside the same venue and walk a few steps apart to see each other. Press **K** on foot for actions. Press **L** again to see who is online, who hosts and how you are connected.

### Quick messages

Once connected, use the number row on your keyboard during play or press **L** and tap a phrase below the roster. Your name and message briefly appear on your teammates’ screens.

| 1         | 2           | 3        | 4      |
| --------- | ----------- | -------- | ------ |
| Follow me | Wait for me | I’m next | Got it |

### Direct connections and privacy

Online rooms use **HTTPS relay** by default. Browsers that support WebRTC offer **Connect directly to friends** before creating or joining. When two people opt in, their browsers try to establish a data channel. **Any two players can try a direct connection, even if neither is the host.** A room can mix direct and relayed connections.

- **Connect directly only with people you trust.** Setup uses [Cloudflare STUN](https://developers.cloudflare.com/realtime/turn/) and exchanges connection details. Peers may learn each other’s network addresses. Consider who might join later. Leave this off to avoid disclosing your address through direct connections.
- **What travels directly.** Each player sends their own position, driving state, actions and quick messages. A direct connection to the host also carries nearby traffic and residents. Compatible peers send one player’s state in a 56-byte binary packet and city updates separately. The game offers no voice or video and uses neither camera nor microphone.
- **The relay remains active.** The server continues to receive updates over HTTPS and manages the roster, shared progress, timing and standings. Failed or interrupted connections continue over the relay. During congestion the client prioritizes positions with newer sample times. Press **L** to check the relay status or number of active direct links, along with estimated round-trip time and jitter. The count includes only established direct links.

## Choose an activity

Explore freely without readying up. Press **M** and pick the same landmark under Explore the city to meet on a nearby road. Watch low-flying planes at Yungang Airport or take a group picture under Red Rock Arch. Inside the same venue you can see one another. Minigames and stamps are individual.

Press **L** to play together. All online players except the host select **Ready up**. The host chooses **Start co-op story**, **Airport Relay**, **Power Surge** or **Start race**. A room runs one activity at a time. For **Coastal Sprint** in an online room, every occupied seat must be online. If the host sees **Reconnecting**, wait until disconnected players return or their seats expire.

### Airport Relay · 90 seconds

Head south from Yungang Airport through five gates to Red Rock Canyon. **The same driver cannot take consecutive legs.** In pairs, let one driver take legs 1, 3 and 5 and the other 2 and 4. Travel together and follow the next gate on screen.

- After your leg, keep up but let a teammate cross first when you see **Leg complete · Wait for the next driver**. Press **3** to say “I’m next”.
- If an early crossing did not count, wait for the team objective to update and cross again. If you fall behind, press **R** or select **Join team** in multiplayer to return to the latest handoff.
- With three or more players rotate freely. Each player earns 1,500 credits on first completion.

### Power Surge · 120 seconds

Start in Cape Industrial on a rainy night. Grip is low, so slow down before entering a circle.

1. **Split up.** Follow the routes to the west and east stations. Visit them in either order or swap routes. Stop inside a gold circle for a second until the meter fills. Different drivers must supply the two stations.
2. **Meet at the wind farm.** The first driver can head to Cape Wind Farm early. Once both stations have power, at least two distinct drivers must each stop inside the gold circle for a second. Teammates can share a circle without colliding.
3. **Check the results.** The screen shows your time. The first completion pays 1,750 credits. The multiplayer buttons show your best times for both challenges.

Both challenges require at least two online players to advance. A shared countdown starts when a driver moves off. Stay in the car. Press **R** to regroup. In Power Surge this takes you back to the start. Resetting, menus and photos leave the timer running. If time runs out, restart the challenge together. The host can select **End co-op** early. Each challenge’s first reward goes into your personal save.

### Co-op story · The Last Ferry

A new run starts in chapter one. Players share the chapter, next checkpoint and ending for this run. If separated or joining late, press **L** and choose **Join team** to reach the venue entrance, beach or driving start for this chapter. Cleared checkpoints remain and the timer keeps running. During co-op you can view the map but cannot freely reroute.

| Chapter                   | Team objective                                                                                                                                                                                               |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 01 For Tomorrow           | Press **F** outside the Pelican Hotel, follow the red carpet to reception and press **F** to talk to Auntie Pan. Anyone can finish reading and select **End conversation**.                                  |
| 02 Ninety-Eight Point Six | Walk to the Neon Garage bench and press **F**. Drag the tuner or tap ±0.1 to reach **98.6 MHz**. Select **Lock** and finish the conversation.                                                                |
| 03 Before the Gates Close | When one driver starts, everyone shares 65 seconds. Drive through four gold checkpoints in order, switching drivers if desired. Retry together if time runs out.                                             |
| 04 A Name on the List     | Walk to locker number two on Northport Beach. Press **F** to open it and finish the log and call.                                                                                                            |
| 05 Radio Silence          | Drive through five checkpoints. One player can clear all five, or you can take turns. Watch the interception meter and avoid stopping near police. If the host is intercepted, the team retries the chapter. |
| 06 The Last Ferry         | Enter Sea Breeze Radio. Press **F** at the console. Agree on the broadcast, then have one player choose, finish the epilogue and return to Sunset Bay.                                                       |

- The player who starts the conversation advances the dialogue one line at a time. Others see synchronized subtitles. Closing early leaves the chapter unfinished. Return to the interaction point to start the conversation again.
- In the story one driver can clear consecutive gates. One crossing per checkpoint suffices. Wait for the shared objective before the next gate. Duplicate crossings count once. The first complete choice confirmed by the room determines the finale.
- The host can select **End co-op** in multiplayer. Ending co-op or leaving restores your personal story. Each browser stores co-op rewards and the latest shared ending separately. Late joiners miss earlier rewards. Previously rewarded chapters pay only once. New runs start fresh without checkpoints from the previous room.

### Coastal Sprint

Entering ends your current mission and sends each participant to a grid position on Coast Avenue. Late joiners can follow progress and wait for the next race.

1. Wait for the countdown to finish. It lasts 4.2 seconds online and 3 seconds on LAN or in Same browser mode. Hold **W** or the up arrow to accelerate and **Shift** for nitro.
2. Drive straight for **390 meters** through 4 gates in order within **45 seconds**. The final gate is gold. Stay on course and pass through each gate. Leaving the course, missing a gate, moving farther than the server allows between updates or running out of time results in a DNF. The game blocks getting out of the car and resetting with **R** during a race.
3. Press **L** for standings and times or choose **Forfeit**. The room clock continues in the pause menu and photo mode. Ready up again after results.

## Host on a LAN

Unpack `sunset-bay-1.0.0.zip`, keeping `RoomServer.mjs` beside the included `SunsetBay.html`. A separate `SunsetBay.html` download works solo. The server looks for the packaged filename. Only the computer running the LAN server needs Node.js 22 or newer. Other devices need only a browser. Runtime dependencies are bundled, so you can skip npm.

1. On macOS run Start-LAN.command, or open a terminal in the extracted folder and run the command below. Keep the terminal open.

   ```sh
   node RoomServer.mjs --lan
   ```

2. Find the LAN address in the terminal. Startup messages use Simplified Chinese for a Chinese terminal locale and English otherwise. Each player selects the game language independently. If several appear, choose the one on your friends’ network. Everyone, including the host, opens that address in a browser.
3. Press **L**, choose **LAN server** and enter a name. One person creates a room and selects **Copy code**. The others enter the six-character code to join. Follow the steps above once inside.
4. Press **Ctrl+C** in the terminal to stop the service. This clears all rooms and current results.

LAN uses plain HTTP and WebSocket for trusted private networks. Keep the port off the public internet. Across networks use an HTTPS game site with Online room support.

**Local access only.** Run `node RoomServer.mjs` and open the [local game page](http://127.0.0.1:8787/). By default only this computer has access. Opening the HTML file directly and choosing LAN server tries local port 8787.

**Change ports.** On macOS or Linux run `PORT=8790 node RoomServer.mjs --lan`. In Windows PowerShell run `$env:PORT = "8790"` followed by `node RoomServer.mjs --lan`. Everyone uses the new address printed in the terminal.

## Try two windows

In one profile open the same `SunsetBay.html` or web address in two windows. Press **L** and choose **Same browser**. Host in one window and enter the code in the other. This option appears only when the browser supports BroadcastChannel. The host window handles synchronization and timing. Keep both visible if possible. The room ends when the host leaves or closes the window.

Some browsers isolate local files, private windows or different origins. If the room is missing, run the local service above and open the same local URL twice.

## Shared state and saves

| Scope               | Data                                                                                                                                                              |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Visible in the room | Names, position, heading, actions, messages, driving state, car model and paint, venue, shared objectives and current results                                     |
| Simulated by host   | Traffic, residents, patrols and lights. The host can change weather with **Y** and time of day with **N**. Leaving restores personal settings from before joining |
| Personal            | Solo story and ending, garage, balance, tapes, stamps, neighborhood rewards, street challenge scores, co-op rewards and both challenge records                    |

The host browser simulates 270 civilian cars, 320 residents and two pursuit cars. Others receive city updates. Online rooms prioritize vehicles and pedestrians near each player and periodically refresh the entire city. Distant streets may update later.

Drivers anticipate other players cutting in or braking. Residents dodge cars and yield to approaching runners. Walk up to someone idle and wave with **T** or dance with **K**. They may respond. Busy, crossing or startled residents finish their own activities first. Social tasks and payments are individual.

Your device simulates your car. Normally you can hit civilian traffic but pass through teammates. The browser adapts playback to message spacing. During short gaps it estimates teammate positions using speed, steering and braking, then corrects with new samples. Network changes, host migration or long periods in the background can cause jumps and affect crossings and timing.

The online service temporarily stores membership, latest player and city states, co-op progress and race records. Direct connections also exchange negotiation data. The service removes your record when it receives a normal departure. Later requests clean up expired disconnected seats. Saves stay in this browser and do not migrate automatically between devices, URLs or private windows. Same-origin windows in one profile share storage. There are no cross-device cloud saves, free-text or voice chat, automatic matchmaking or persistent leaderboards.

Leave a Light On, personal hints and city encounters stay in solo play. Connecting suspends personal navigation. A disconnect keeps it suspended while the room reconnects. After leaving or a failed join, open Missions to resume from your last confirmed clue. The six shared chapters and their subtitles remain separate.

## Disconnects and troubleshooting

- **Stutters.** Online play tries to stay connected through short freezes. Suspending the entire browser may still disconnect you. Leaving co-op returns to multiplayer. When **Create room** appears you can regroup.
- **Lost connection.** Online and LAN rooms try to reconnect automatically. Keep the page open without refreshing. Online players normally appear offline after 7.8 seconds without an update. For players whose browser reports that the background heartbeat is unavailable, this takes 13 seconds. Their seats expire 24 seconds after the last update. LAN seats last 15 seconds from the time the server detects a disconnect. If the host goes offline, a connected teammate takes over. A former host who reconnects with the same session before expiry keeps their identity. The successor stays in charge while online. Wait for the roster and shared objective to refresh before moving.
- **Expired seat or refreshed page.** Rejoin a surviving room with its original code. Catch up to the current story chapter or wait for the next sprint. To leave deliberately press **L** and choose **Leave room**.
- **Missing room.** Check the version, mode and six-character code. On LAN check the URL and port and allow communication between Wi-Fi devices. Other devices cannot use the host’s `127.0.0.1` address.
- **Handoff or power failure.** Keep at least two players online. Switch drivers for the next relay gate. For Power Surge have two different drivers supply the stations before parking at the wind farm. Follow shared progress on screen.
- **Invisible teammates.** Both players must be outside or in the same venue. Move apart to avoid overlap. Press **L** for the roster and status such as City synced.

## Build from source

Building from source and running tests require development dependencies. Use Node.js 26 and npm. In the directory containing `package.json`, run the following commands. Initial installation requires access to the npm registry.

```sh
npm run check:source
npm ci --ignore-scripts
npm test
npm run build
```

`npm run build` produces both `SunsetBay.html` and `RoomServer.mjs`. After building, `npm start` serves only this computer and `npm run lan` opens access on the LAN.

`npm test -- tests/integration/server.test.ts` briefly listens on random local ports to test WebSocket and same-browser rooms, invites, reconnection, race timing and standings. `tests/integration/team.test.ts` and `tests/integration/cloud.test.ts` cover co-op and online rules using Node’s built-in SQLite for the online database simulation.

For online development run `npm run cloud` to generate `dist/server/index.js` including game assets. The ES module Worker needs a D1 binding named `DB`. For a new database apply `drizzle/0000_players.sql`, `drizzle/0001_city.sql` and `drizzle/0002_presence.sql` in order. For existing databases apply only missing migrations before switching the Worker. Serve the game and `/api/room` on the same origin. Update the page, Worker and LAN server together so clients and servers agree on the city data format.
