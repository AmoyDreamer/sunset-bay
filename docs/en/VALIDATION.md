# Validate a build

**English** · [简体中文](../zh-CN/VALIDATION.md)

Record the commit, operating system, browser, graphics device and game settings. Follow the [development guide](DEVELOPMENT.md) to install the tools. Use temporary browser profiles and local rooms. Keep real saves, invitation links and credentials out of test data.

## Build and gameplay

1. Run `npm run ci:docker` from a full checkout. Record the tested tree, architecture and result. Use `npm run build` to generate a local copy of `SunsetBay.html`. Open it offline and check the map, navigation, pause menu and controls.
2. Follow [Leave a Light On](PLAY.md#leave-a-light-on) on foot and by car. Try both routes and replies in separate saves. Reload and revisit the hotel. Confirm the selected reply survives and rewards are granted only once.
3. Switch languages in Settings, then restore browser language selection. Check text and controls in portrait and landscape. Record which checks used emulation and which used a physical device.

## Driving and graphics

Compare dry roads, wet roads at sunset and a rainy night on the same device. Check steering, braking, gear changes and the speedometer. Inspect reflections and shadows in photo mode, then resume driving.

Use the [hardware comparison](DEVELOPMENT.md#compare-renderer-versions) to measure frame intervals, startup time and input response. Report the median and the 95th percentile where available. Browser callback rate and completed WebGL draws measure different events. Report software rendering separately.

## Rooms and shared progress

- Build with `npm run cloud`. Run `npm run test:room` and `npm run test:room -- --worker` for local and hosted room logic. Follow the [multiplayer guide](ONLINE.md) to verify invitations, readiness, objectives and exits with one player in each language.
- Run the [six-player network tests](DEVELOPMENT.md#six-player-network-tests). Check room occupancy, reconnection, host migration, shared objectives, endings and seat cleanup. Use `npm run replay` to check sprint timing under simulated jitter and packet loss.
- When reporting results, separate simulated latency, multiple browsers on one computer and measurements on independent networks. A test with 6 clients on one computer cannot establish cross-region performance.

## Packaging and recovery

Run `npm run verify`, `npm run release:pack` and `npm run check:deployment -- --release`. Verify the checksums, extract each ZIP separately and run its self-test. Use the [rollout checklist](DEPLOYMENT.md#verify-a-rollout) only for an authorized deployment. Keep the tested files and the configuration needed for rollback.
