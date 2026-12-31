# Sunset Bay changelog

**English** · [简体中文](CHANGELOG.zh-CN.md)

## 1.0.0 · Unreleased

- **Explore the city.** Drive or walk through 288 blocks, visit 9 interiors and follow a six-chapter story. In [Leave a Light On](docs/en/PLAY.md#leave-a-light-on), choose how to reply and return to the hotel to see what happens next.
- **Play together.** Join up to 6 players in a [room](docs/en/ONLINE.md) for co-op missions, relays and races. Each player can choose English or Simplified Chinese.
- **Play offline or host a game.** Open `SunsetBay.html` for solo play. [Set up a server](docs/en/DEPLOYMENT.md) for LAN or online rooms. Progress stays in the browser.
- **Self-hosting and licenses.** The Worker self-test now runs on early Node.js 24 releases. Packaging verifies completion and retains the notices for Earcut, async-limiter, Geometric Tools, LTC, Filament and EON. Bundles omit unused shader implementations. The license inventory lists texture credits once. Each ZIP includes separate English and Simplified Chinese asset guides.
- **Worker tests.** The local Worker simulator now uses the same patched `ws` package as the LAN server.
- **Maintainer tools.** Safe merge 2.1 can [reuse local Docker CI results](docs/en/DEVELOPMENT.md#reuse-a-local-ci-result) for up to 24 hours. Both push commands require the same preflight checks and separate authorization. A missing or damaged receipt stops the local fast-forward after a push.
- **Contributing.** Tests check the full commit SHA of every reviewed GitHub Action, including named steps. The pull request templates separate contributor checks from the maintainer’s post-merge audit.
