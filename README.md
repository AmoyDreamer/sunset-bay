# Sunset Bay

**English** · [简体中文](README.zh-CN.md)

[Play](docs/en/PLAY.md) · [Self-hosting](docs/en/DEPLOYMENT.md) · [Saves and privacy](docs/en/PRIVACY.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

Seven years after the ferry Egret ran aground in a typhoon, the Pelican Hotel calls. Your father left a package at the front desk. Drive down rain-soaked Coast Avenue to meet Auntie Pan, or invite friends to a relay from the airport to the canyon.

![Sunset Bay in-game view of a red sports car on the wet coast road between the hotel and the Ferris wheel](docs/coast.jpg)

**Beyond the Coast** features 288 city blocks, 9 venues to explore indoors and a six-chapter story. Play solo offline or join a room for up to 6 players. Share the same traffic, play through the story together, team up for Airport Relay and Power Surge, or race in Coastal Sprint.

**Story spotlight** · Who keeps calling the Pelican Hotel to ask about the light? In [Leave a Light On](docs/en/PLAY.md#leave-a-light-on), follow the recordings to North Cape Docks. Back at the hotel, preview a message or a signal from the porch light. Confirm your choice and visit the desk again to see how the night shift answers. This optional story pauses in multiplayer.

**[Download v1.0.0](https://github.com/AmoyDreamer/sunset-bay/releases/tag/v1.0.0)** · First open-source release. For solo play, download just `SunsetBay.html`. Separate archives are available for LAN play and self-hosting. See the [release notes and checksum instructions](CHANGELOG.md).

## Play now

If you already have `SunsetBay.html`, open it in a browser with WebGL 2 to drive offline. To get started with the code, see [Build from source](#build-from-source). To play across networks, follow the host’s invitation or meet on the same self-hosted site. Use **WASD** to drive or walk, **F** to enter, exit or interact, **M** for the map, **J** for missions and **L** to host or join a room.

- The [player guide and six-chapter walkthrough](docs/en/PLAY.md) covers keyboard, controller, touch, saves and missions.
- The [multiplayer guide](docs/en/ONLINE.md) covers online rooms, same-browser play and LAN play. Use the same connection mode as the host and connect to the same site, server or browser profile.
- Browse [all documentation](docs/README.md) for guides to gameplay, development, operations, licensing and releases.

### Languages and co-op

The game supports English and Simplified Chinese. On first launch the game uses the first supported language in your browser preferences. If none match, it opens in Simplified Chinese. Press **Esc** or tap Pause at the top right, then select the globe in the pause menu. Choose **Use browser language** to restore automatic selection. Players in one room can read objectives, subtitles and quick messages in different languages.

In online and LAN rooms, keep the page open while the game tries to reconnect. If the host disconnects, another online player can take over. Rejoining with the same session before the seat expires preserves your identity. In Same browser mode, closing the host window ends the room. Check the version in the pause menu before hosting. Developers can read about [localization and testing](docs/en/LOCALIZATION.md).

## Build from source

Use Node.js 26 and npm. Include development dependencies when installing. The first install needs access to the npm registry. Local play needs no cloud account, key or database. Run these commands from the repository root.

```sh
npm run check:source
npm ci --ignore-scripts
npm run build
npm start
```

For TypeScript development, use `npm run dev` after installation. Vite serves the client on loopback and reloads the whole page on edits. For LAN play during development, keep `npm start` running on port 8787 in a separate terminal. Use `npm run verify:full` for the complete local checks after installing the test browser as described in [Development](docs/en/DEVELOPMENT.md).

To run the main-branch checks on a local Ubuntu container, use `npm run ci:docker`. See [Local CI](docs/en/DEVELOPMENT.md#run-ci-locally-with-docker) for prerequisites and the six-player check. For a verified local export and recovery drill, see [Emergency release](docs/en/RELEASING.md#emergency-release). Emergency publication to GitHub requires a private repository. Once public, follow the [public maintenance process](docs/en/DEVELOPMENT.md#public-maintenance).

Open <http://127.0.0.1:8787/>. Rebuild and restart the server after source changes. On a trusted LAN you can use `npm run lan` instead. For play across networks, follow the [deployment guide](docs/en/DEPLOYMENT.md) to run the Worker. The game, room requests and invitations share an origin. No hostname is needed at build time.

With the local server running, press **L** and select **LAN server** in two windows. Create a room in one, then enter the code in the other. Before contributing, review [commit identity and history](CONTRIBUTING.md#commit-identity-and-history).

## Where to make changes

| Goal                                             | Start here                                                                                                                                          | Verify                                                                                                             |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Understand the frame loop, rendering and driving | [Client](apps/game/main.ts), [Simulation](modules/simulation/sim.ts)                                                                                | `npm test -- tests/integration/sim.test.ts tests/integration/transmission.test.ts`                                 |
| Adjust venues, story or co-op missions           | [Venues](apps/game/gameplay/interiors.ts), [Story](modules/simulation/plot.ts), [Operations](modules/room/operations.ts)                            | `npm test -- tests/integration/venues.test.ts tests/integration/plot.test.ts tests/integration/operations.test.ts` |
| Change room behavior or the protocol             | [Protocol](modules/protocol/protocol.ts), [LAN server](apps/lan/server.ts), [Worker](apps/worker/worker.ts), [Migrations](drizzle/0000_players.sql) | `npm test -- tests/integration/server.test.ts tests/integration/cloud.test.ts`                                     |
| Check the whole change                           | [Agent instructions](AGENTS.md), [Development](docs/en/DEVELOPMENT.md), [Contributing](CONTRIBUTING.md)                                             | `npm run verify`                                                                                                   |

[Architecture](docs/en/ARCHITECTURE.md) explains how simulation, rendering, rooms and transports work together. The [validation guide](docs/en/VALIDATION.md) covers gameplay, performance and multiplayer checks. [GitHub Actions](.github/workflows/ci.yml) checks Git history, commit emails, sensitive data, licenses and deployment addresses. It replays network failures, tests offline and bilingual multiplayer sessions, and builds and checks the packages. Pull requests must be up to date with `main` and pass `verify` before merging. Only new verified release tags trigger publication. Operators [update their own sites](docs/en/RELEASING.md) separately.

## License

Open **Credits and licenses** in Settings to read the full notices offline. Read the [open source checklist](docs/en/OPEN_SOURCE.md) before contributing or redistributing. Use the [private reporting procedure](SECURITY.md) for security issues.

The original source is available under the [MIT License](LICENSE). Dependencies, embedded code and fonts retain their [third-party licenses](THIRD_PARTY.txt). The sky and road textures come from Poly Haven. See [credits and CC0 terms](assets/CREDITS.md) for attribution.
