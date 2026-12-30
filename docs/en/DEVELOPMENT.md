# Local development

**English** · [简体中文](../zh-CN/DEVELOPMENT.md)

Run commands at the repository root with **Node.js 26** and npm. Install `devDependencies` for Vite, Vitest, esbuild, Oxlint, TypeScript, Prettier and Playwright. Local solo and room tests need no online account or cloud credentials. Archive regression tests skip locally if `zip` or `unzip` is missing. CI and packaging require both.

## First launch

```sh
node --version
npm run check:source
npm ci --ignore-scripts
npm run build
npm start
```

Open the printed URL, by default <http://127.0.0.1:8787/>. On a fresh save you should see a car on Coast Avenue and the minimap. Press **M** for the city map. Picking a road should resume driving with navigation. Press **Ctrl+C** in the terminal to stop the server. See the [player guide](PLAY.md).

You can also open the generated root `SunsetBay.html` directly in a WebGL 2 browser. Files and HTTP pages may use separate storage. Keep the launch method, profile and port consistent when debugging progress.

## See your changes

For everyday client work, run `npm run dev` in a second terminal. Vite prints its loopback URL and proxies `/ws` to port 8787. If that server is unavailable, solo play still works. A full reload replaces the game loop, WebGL context, audio and room connection. Rejoin after edits. To test the packaged page, use the build commands below. The LAN server reads `SunsetBay.html` from disk on each request.

| Change                                         | Run in another terminal     | Confirm                                                                    |
| ---------------------------------------------- | --------------------------- | -------------------------------------------------------------------------- |
| Client, styles or textures                     | `node tools/build/build.ts` | Refresh. This also works for offline page changes alone                    |
| `apps/lan/server.ts` or shared Node room logic | `npm run build`             | Stop the server, run `npm start` again and create a new room               |
| `apps/worker/worker.ts` or online protocol     | `npm run cloud`             | Inspect `dist/server/index.js` and verify behavior with local Worker tests |
| Shared logic or build process                  | `npm run verify`            | Verify page, room server and Worker                                        |

For LAN debugging open two windows locally, press **L** and choose **LAN server** in both. Host in one and join with the six-character code in the other. Ready up and have the host start an activity. Use `npm run lan` only for devices on a trusted network. It listens on all IPv4 interfaces. See the [multiplayer guide](ONLINE.md) for other modes.

## Tests and checks

Start with targeted tests. Use the [test map](#test-map) to find tests for each module. The [architecture guide](ARCHITECTURE.md) explains the frame loop, saves and which component owns room state. Test names are in English. The second command selects the test for a position update that arrives at the same time as a race forfeit.

```sh
npm test -- tests/integration/environment.test.ts tests/integration/venues.test.ts
npm test -- -t "preserves a forfeit" tests/integration/cloud.test.ts
```

Run `npm run verify` before committing. It runs these steps in order and stops on errors. Rerun a failed step after fixing it.

| Step                              | Coverage                                                                                                                                                                                                                                                                 |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run check:source`            | Checks the source tree, dependencies and embedded assets, then scans source files for deployment addresses                                                                                                                                                               |
| `node tools/checks/notices.ts`    | Compares `THIRD_PARTY.txt` with the notices generated from the installed dependencies and asset credits without modifying it                                                                                                                                             |
| `npm run check`                   | Runs `npm run check:docs`, `npm run lint`, `npm run typecheck` and `npm run format:check`. Oxlint rejects warnings. The [compiler check](../../tools/checks/boundaries.ts) checks every file under its assigned TypeScript environment and enforces the dependency graph |
| `npm run test:coverage`           | Runs Vitest in Node with [in-memory SQLite](../../tests/fixtures/room-db.ts) and in local workerd with the D1 migrations. V8 includes unimported production files                                                                                                        |
| `npm run build`                   | Generates `SunsetBay.html` and `RoomServer.mjs`                                                                                                                                                                                                                          |
| `node tools/build/build-cloud.ts` | Embeds the verified HTML in the Worker locally, reusing the page built in the previous step                                                                                                                                                                              |
| `npm run smoke`                   | Checks embedded font, textures and licenses, tests a bundled two-player WebSocket room on a temporary loopback port and completes five relay legs in-process with the Worker. No browser required                                                                        |
| `npm run check:deployment`        | Scans source files, documentation and build outputs for hardcoded deployment addresses                                                                                                                                                                                   |

Before standalone `smoke` or `check:deployment` run `npm run build` and `npm run cloud` sequentially. Both write the same HTML.

Run browser tests, the six-player simulations, sprint replay and packaging separately from `npm run verify`. See [self-hosting](DEPLOYMENT.md) for packaging and site checks.

Run `npm test` for Vitest without coverage, or `npm run test:watch` during development. `npm run test:coverage` writes reports in `coverage/`. Minimum coverage is 80% for statements, 71% for branches, 75% for functions and 81% for lines. See [Vitest settings](../../vitest.config.ts).

Vitest allows 60 seconds of wall time for each full driving route in `city.test.ts` and `plot.test.ts`. Coverage instrumentation on shared runners can push these tests past the 15-second default. The simulation still advances at 90 Hz with the original frame caps and mission deadlines. Measure frame times with the separate GPU benchmark.

## Run CI locally with Docker

Run targeted tests while editing. Require a passing full local check before pushing. Private merges can [reuse a local CI result](#reuse-a-local-ci-result). Hosted acceptance through [GitHub Actions](../../.github/workflows/ci.yml) requires separate authorization. The local command uses no Actions minutes and cannot update a GitHub check. It neither publishes a release nor deploys the game.

Use a full Git checkout, Bash, tar, npm and a running local Docker Engine with Buildx on Linux, macOS or WSL. Select a Unix socket context with its built-in builder and unset `DOCKER_HOST`. The first build needs network access for public tools and Chromium. Every run installs and audits the locked npm dependencies. You do not need a local browser, project dependencies or a GitHub token.

```sh
npm run ci:docker
npm run ci:docker -- HEAD
npm run ci:docker -- --software HEAD
```

- The first command tests the current contents of tracked files, including staged and unstaged edits. Review new files and use `git add -N` on the ones to test. The command stops if any untracked, non-ignored files remain.
- The second command tests the committed tree. Replace `HEAD` with an ancestor commit to replay it using the current harness. Only replay trusted code with compatible Node and Playwright versions.
- The third command builds the game and Worker after the preflight checks and runs only the [six-player software check](#measure-software-rendering-separately). Omit `HEAD` to test local edits. A pass here still needs the full check before pushing.

The [launcher](../../tools/ci/docker.sh) builds the [tool image](../../tools/ci/Dockerfile) without a source context. It sends a Git bundle of the current branch history and an optional patch over standard input. The disposable container runs as an unprivileged user, with no project mount or published ports. The [verification script](../../tools/ci/verify.sh) checks history, sources, licenses and deployment addresses, scans history and the exported index with Gitleaks, installs dependencies without install scripts, audits them, checks both languages, runs `npm run verify:full` and scans the packages. Logs go to the terminal. Test builds stay in the container and disappear on exit.

The image pins Ubuntu 26.04 and Node.js 26.15.0 with npm 11.21.3. It installs the headless shell and OS packages at image build time using the Playwright installer verified against the lockfile. The job uses 2 logical CPUs, an 8 GiB memory limit and 2 GiB of shared memory. The 20-minute limit starts after image preparation. Exit code 124 indicates a timeout. Check the failing step and Docker resources before retrying.

Use the engine’s native architecture for routine runs. For diagnostics on ARM with x64 emulation, use `DOCKER_DEFAULT_PLATFORM=linux/amd64 npm run ci:docker -- HEAD`. In this mode only, the launcher removes the container’s stack limit to let the Go scanner start under QEMU. The 8 GiB memory cap and test deadlines still apply. Emulation can cause timeouts. Recheck failures on native x64 and keep the hosted run as the final acceptance check. Compare completed frames and story progress separately from frame rates.

## Public maintenance

Start from the latest `main` and follow the [repository protections](OPEN_SOURCE.md#repository-settings-at-publication). Keep changes local until remote activity is authorized and CI costs are confirmed.

1. Check [Git identity and history](../../CONTRIBUTING.md#commit-identity-and-history) before pushing. Verify the submitting account’s email privacy before opening a pull request, even a draft. A hosted test merge can expose an address before review. If uncertain, stop and contact a maintainer privately.
2. Review scripts, workflow changes and dependencies before running them. Run `npm run ci:docker -- HEAD` on the clean candidate without credentials. With authorization, push only the topic branch and submit a pull request to `main` with the test results. Omit `[skip ci]` because a skipped workflow can leave required checks pending.
3. Confirm the base and head commits, expected merged tree, approvals and required `verify` result for the current revision. If either branch moves, review and test again. Use a permitted merge method that preserves attribution. Never relax protections to merge.
4. After merging, fetch the resulting commit. Compare its tree with the reviewed tree and check author, committer, signatures where required and post-merge results. Run the [pull request audit](OPEN_SOURCE.md#check-merged-pull-requests) before releasing. Stop on a mismatch and report sensitive findings [privately](../../SECURITY.md).

## Review and merge without a pull request

During private preparation, use a trusted clone and a dedicated topic branch. GitHub can create a [test merge](https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request) before a pull request is merged. Local hooks cannot control its author. This path opens no pull request and leaves account and repository settings alone. It cannot clean up an earlier test merge.

1. Inspect unfamiliar changes to scripts, dependencies and CI before running any project commands. Fetch the intended base with `git fetch --no-tags origin main`. Local `main` and `origin/main` must match. Leave the topic checked out and clean. No other worktree may have the main branch checked out.
2. Run `npm run review:prepare` (alias `npm run merge:prepare`). It runs the identity and history checks available through `npm run privacy:check`, checks fast-forward ancestry and whitespace, then prints the scope and a review ID. Review the printed commit range locally, including intermediate changes, tests, generated files and migration or compatibility risks. Ask for a second review when appropriate. Record findings privately. The ID binds the base, head, tree, branch and origin. It cannot prove a person reviewed the diff.
3. Run `npm run merge:local` and enter the full ID after review. For noninteractive use, pass the reviewed ID as shown below. The command verifies the full CI result against the candidate tree, running the suite if necessary, then checks the branch again. It advances the free local main ref only if the old commit still matches. The topic stays checked out. The default makes no GitHub request.
4. Keep the printed receipt digest separately. Use the second command below to verify the receipt, the main tip and the history of locally visible refs. Replace the shell variables with the values from the respective steps.

```sh
npm run merge:local -- "$REVIEW_ID"
npm run merge:verify -- "$RECEIPT"
```

### Reuse a local CI result

During private preparation, both `npm run merge:local` and `npm run merge:safe` automatically check the most recent full Docker run. Choose one way to test on the topic branch.

- **Before committing**, run `npm run ci:docker`. Commit exactly the tested files and modes in one commit whose only parent is the original `HEAD`. Even a documentation edit changes the tree.
- **After committing**, run `npm run ci:docker -- HEAD` in a clean checkout. Keep that commit unchanged. Amending it changes its identity even if the tree still matches.

Both commands always run the full suite. Starting a new full run invalidates the previous result, even if the new run fails. The software-only check cannot create or refresh a record. A failure invalidates the previous result. A release export with `--export` invalidates the record and runs its own full suite without issuing a new record for merging.

Safe merge 2.1 can reuse a passing result for up to 24 hours without extending its lifetime. The first successful reuse binds a tested patch to that exact commit. Use the same trusted clone on the same machine and keep the topic branch, local `main` baseline and `origin` unchanged. With a valid review, the tool runs the full suite automatically if the record is missing, damaged or expired, or if the tree, Docker image, platform or verification policy differs.

The log shows the selected mode. `Local CI (full)` runs the entire suite. `Local CI (refresh)` reuses a passing result and repeats the security checks. Both require a clean checkout and a current review for merging. Docker rechecks Git history, scans for secrets with Gitleaks and runs `npm audit` against current advisories. Check failures stop the merge. Reuse never grants push approval or satisfies required hosted checks.

Keep the verification record `bay-ci.json` and its authentication key `bay-ci.key` in Git’s private directory. Neither goes into the container. Never share or import either file. Anyone who controls the local account can also replace both files. If you doubt the machine’s integrity, verify again in a trusted environment.

### Optional remote update

**Private repositories only.** The remote tool rejects changes under `.github/workflows`. Stop and obtain separate review and authorization for workflow maintenance. Keep the guard in place. Keep the local commands above when no remote write is authorized. For a real update use `npm run merge:safe` on the reviewed topic instead of advancing local main first. Use a single GitHub SSH URL for fetch and push, a fresh branch name and a reviewed commit subject containing `[skip ci]`. Install the reviewed hooks with `npm run privacy:install`. Leave the PR feature and account settings alone.

1. On a trusted Mac, create a [fine-grained access token](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens) for this repository only. Select the owner, **Only select repositories** and exactly the intended repository. Set an expiry of 90 days or less. Allow only read access to Metadata, Contents, Pull requests and Actions. Leave account and write permissions off. Check the grant on GitHub. Successful reads cannot prove that the token lacks wider permissions.
2. In a private terminal run `npm run merge:setup`. Verify the displayed `OWNER/REPO` before entering the token at the system's hidden password prompts. Keychain stores it under `sunset-bay-merge-readonly` with the repository as the account. Setup never overwrites an existing item and runs the doctor after saving. Approve the expected Keychain read once when macOS asks. Keep the token out of chat, shell arguments, logs, files and containers. Only use trusted code with access to credentials.
3. Run `npm run merge:doctor` to check the pinned Node version, Git identity, history, hooks, local Linux Docker engine and builder, SSH read access and the GitHub API. This check does not test write access. Use `npm run merge:doctor -- --local` to skip GitHub, SSH and Keychain. On other platforms provide a fine-grained token via `BAY_MERGE_TOKEN` from a secret manager for that invocation only. On macOS the reader uses Keychain exclusively. If access fails, fix the cause and repeat the check. To rotate, revoke the old token on GitHub and remove only the matching item in Keychain Access before running setup again.

With explicit push approval run `npm run merge:safe`, review the displayed destination and commits, then enter the full review ID. Press Enter without an ID to cancel. An authorized noninteractive invocation can use `npm run merge:safe -- "$REVIEW_ID"`. The older `npm run merge:local -- "$REVIEW_ID" --push OWNER/REPO` runs the same preflight and receipt checks. The named repository must match the GitHub SSH `origin` exactly. For a local rehearsal use `--rehearsal` as shown below. The tool rejects `--push local`. The API client only reads the named repository. Git uses its own push credential.

The tool requires a private repository, unprotected `main`, no open pull requests and only the unchanged, active `ci.yml` workflow. It verifies the base and topic before and after Docker checks, including when it reuses a result. The pre-push hook checks both old tips. A single `git push --atomic` creates the topic and fast-forwards main without tags. It checks both remote tips, the tree, both raw attribution addresses, PR state, workflow and candidate runs immediately and again after 30 seconds. Both commands check receipt integrity before advancing local main and verify the result afterward. Later events and external integrations remain possible. Never bypass required checks.

For zero hosted activity use a disposable clone whose sole origin is the absolute path to a local bare repository. Set local and tracking main to the same base, install the hooks, review the clone's own ID and run `npm run merge:safe -- --rehearsal "$REVIEW_ID"`. This exercises Docker checks and atomic Git transport without calling GitHub or Keychain. It rejects GitHub origins. Run `npm test -- tests/integration/merge.test.ts tests/integration/history.test.ts` for isolated regression tests with synthetic credentials and simulated service responses.

### Recovery

If Keychain access times out before the push, resolve the prompt and confirm authorization before trying again. An eligible local result can still be reused. After Docker checks pass, save the merge receipt digest printed before the push. Its file in the Git common directory proves neither push success nor permission to retry. Full local runs and merges share `bay-merge.lock`. After an interruption, check that no verification or merge is still running before removing a stale lock directory. Inspect both tips with `git ls-remote --heads origin` and run `npm run merge:verify -- "$RECEIPT"` for a read-only check.

If the receipt is missing or damaged, stop and inspect both remote tips. The push may already have succeeded. Never recreate the receipt or repeat the push to repair it.

If both remote tips match the intact receipt but local main still points to the base, stay on the clean reviewed topic and run `npm run merge:recover -- "$RECEIPT"`. Recovery repeats the checks, refreshes the tracking ref when necessary and can only fast-forward local main. It never pushes. If either tip differs, a hosted run appeared or the base moved, stop and investigate. Obtain a fresh review and authorization before any new attempt. Never force or automatically repeat a push.

## Test map

Find source files by name under `apps/game/` and `modules/`. Each short test name corresponds to `tests/integration/<name>.test.ts`.

| Change                                       | Inspect first                                                                                                                  | Targeted tests                                                                                                  |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| Locale, subtitles, strings                   | `i18n.ts`, `locale.ts`, `shell.ts`, `locales/`                                                                                 | `i18n`, `locale-coverage`, `multilingual-room` and both browser scenarios                                       |
| Driving, tires, transmission, collisions     | `sim.ts`, `cars.ts`, `main.ts`, `tireFeedback.ts`                                                                              | `sim`, `dynamics`, `vehicle-dynamics`, `transmission`, `contact`, `pedals`, `tire-feedback`, `impact-feedback`  |
| Keyboard, mouse, touch, controllers, menus   | `main.ts`, `pad.ts`, `padInput.ts`, `menu.ts`, `hud.ts`, `index.html`, `style.css`                                             | `pad`, `pad-session`, `haptics` and browser checks                                                              |
| Camera, reflections, effects, sound          | `renderBudget.ts`, `lens.ts`, `reflections.ts`, `effects.ts`, `audio.ts`, `tireFeedback.ts`                                    | `renderBudget`, `environment`, `tire-feedback`, `impact-feedback` and in-browser graphics and audio checks      |
| Terrain, buildings, map, navigation          | `world.ts`, `buildings.ts`, `expansion.ts`, `coast.ts`, `map.ts`, `sim.ts`                                                     | `city`, `environment`, `expansion`, `venues`                                                                    |
| Residents, traffic, pursuits, social         | `life.ts`, `people.ts`, `social.ts`                                                                                            | `city`, `traffic-behavior`, `pedestrian-safety`, `social`                                                       |
| Solo story, interiors, stamps, saves         | `plot.ts`, `story.ts`, `interiors.ts`, `places.ts`, `outings.ts`, `venueBoard.ts`, `sim.ts`                                    | `plot`, `venues`, `sim`                                                                                         |
| Rooms, reconnects, races, co-op              | `network.ts`, `hub.ts`, `packets.ts`, `protocol.ts`, `team.ts`, `operations.ts`, `apps/lan/server.ts`, `apps/worker/worker.ts` | `network-packets`, `lobby-connection`, `server`, `cloud`, `team`, `six-player-story`, `operations`              |
| Snapshots, direct connections, interpolation | `internet.ts`, `presence-worker.ts`, `fast.ts`, `datagram.ts`, `motion.ts`, `cityLink.ts`, `streampack.ts`                     | `cloud-transport`, `presence-worker`, `datagram`, `motion-prediction`, `cityLink`, `cloud`, `pedestrian-safety` |
| Documentation, translation and packages      | `tools/checks/check-docs.ts`, `tools/release/package-release.ts` and `tools/release/release-files.ts`                          | `docs`, `distribution`, `release-files`, `release-workflow`                                                     |
| Platform boundaries and room admission       | `tools/checks/boundaries.ts`, `apps/worker/worker.ts`                                                                          | `boundaries`, `tests/worker/room.test.ts`                                                                       |

## Additional checks by change

### Graphics and controls

Run `npm run build` to rebuild `SunsetBay.html` and `RoomServer.mjs`. Install the matching Chromium headless browser before the first run and after Playwright upgrades.

```sh
npx playwright install --only-shell chromium
npm run test:browser
npm run test:room
npm run cloud
npm run test:room -- --worker
npm run test:room -- --fallback
```

After installing Chromium, `npm run test:e2e` runs the Playwright Test projects for offline play, the gamepad, the field recorder, LAN, the Worker, fallback without the heartbeat thread, Vite development and ten join/leave/reload cycles. `npm run verify:full` builds first and also runs coverage, sprint replay, all three six-seat simulations, the software rendering check with six clients and packaging. GPU benchmarks are separate. On failure, fix the first failing step and rerun it. Browser retries are disabled.

For an optional local WebKit check, run `npx playwright install webkit` once, then `npm run cloud` and `npm run test:room -- --webkit`. A nine-second host stall interrupts both movement and presence. The guest must take over. Both clients must recover the original seats and chapter without taking the room back or joining again. WebKit can delay worker traffic while the page is blocked. Chromium separately checks uninterrupted presence during a guest stall. CI runs the Chromium suite.

Both the Chromium Worker project and the WebKit project run [the chapter five browser test](../../tests/e2e/chapter-order.ts). One browser receives a scripted six-seat roster. An older request carries the start of the drive, then a newer roster still shows chapter four. Check the HUD and lobby in English on Chromium and in Simplified Chinese on WebKit. Only the newer roster may change the host. For timestamp ties, command retries and run boundaries, run `npm test -- tests/integration/chapter-order.test.ts`.

Run `npm run test:room -- --fallback` for [chapter five acceleration](../../tests/e2e/chapter-start.ts). One SwiftShader client with Web Workers disabled joins a six-seat fixture. The test withholds animation callbacks while timers and network polls continue. One case presses W before the first street draw. The other lets a parked view reach the renderer, then holds callbacks again before pressing W. The timer must respect the parked frame’s fence and still submit one moving frame. The car must stay parked until W is pressed, then move forward and send one valid `roll` before 8 fresh position samples pass. The shared room referee must accept it. The test checks each accepted command in order. A short press leaves the host vulnerable to the chase while slow machines finish drawing. After the launch, the only allowed change is one valid host retry after at least 7 seconds, with the same run and gate, a cleared start and one additional failure. A duplicate launch, a checkpoint or an earlier reset fails the test. The visible speedometer must leave zero by the time the room receives the start. While callbacks are held, the timer must submit exactly one world frame, with a positive speed. A DOM observer must see positive speed before submission, even with no remote poses. Launch must not link another shader program. The next draw must wait for that fence. After callbacks resume, each of the first three world draws at 352 × 216 must submit more than 40,000 and fewer than 120,000 triangles. After the measurement, the test checks the buffer size, verifies that antialiasing is enabled and checks for WebGL errors. The test observes the game’s WebGL fences. Each must signal completion before the next submission, with a zero timeout on every poll. The logged times start at callback resumption and include the wait for prior work. Record the first post-resume completion separately. Each `workMs` sample spans the first nonempty triangle draw to the first successful fence poll. It includes CPU submission and polling delays. For the next 20 intervals the test reports the median, 95th percentile and maximum, and rejects overlapping submissions, blocking waits or a forced finish. Compare timings on the same device under comparable load. Measure frame rates separately. Run `npm test -- tests/integration/simulation-clock.test.ts tests/integration/frame-queue.test.ts` to check the clock and rendering queue.

Run `npm test -- tests/integration/hosting.test.ts tests/integration/rollout.test.ts tests/integration/updates.test.ts` for cache policies, mixed builds, failed probes and update messages. [The browser test](../../tests/e2e/updates.ts) checks both languages, network failures and a single page load in Chromium and WebKit. `npm run smoke` exercises the rollout checker against the bundled Worker in memory, skipping the real delays. CI never needs a live target.

For the notebook, run `npm test -- tests/integration/lantern.test.ts tests/integration/notebook.test.ts tests/integration/venues.test.ts tests/integration/expansion.test.ts`. These checks restore each checkpoint and cover routes, replies, encounters, a simulated drive through traffic, collisions and suspension on joining a room. They also check the two desk props and porch light across ten visits, including reduced motion and a failed join. After building, `npm run test:browser` includes first-hour checks and an emulated standard controller. Run `BAY_NOTES_MATRIX=1 npx playwright test --project=offline tests/e2e/lantern.ts` for both languages, both routes and both replies. Chinese uses the keyboard and mouse. English uses emulated touch throughout. The full matrix covers first-try and corrected booth choices, preview, confirmation, reload and replay. The Chinese cases also switch to English after revisiting. Set `BAY_NOTES_SHOTS=1` to save five screenshots per case locally. These scripts cannot establish what a first-time player understood.

Run `npm run test:browser` on a fresh build. The [first-hour tests](../../tests/e2e/first-hour.ts) open a save without notebook data, write the first entry and reload. They also cover arriving on foot or by car and monitoring listeners, timers, framebuffers and oscillators over ten visits. Verify both replies on a return visit. Use separate benchmarks for frame rates.

The [browser script](../../tests/e2e/browser-smoke.ts) opens the standalone file offline. It uses a 960 × 600 desktop layout with a 480 × 300 SwiftShader drawing buffer and waits up to 180 seconds for first-frame pixels. It checks WebGL 2 output, minimap, map selection, pause, settings and resume. Page exceptions, console errors or HTTP requests fail the check. On page failure it tries to save `artifacts/browser-smoke.png`. Check hardware performance, controllers, touch and audio separately.

The offline check switches to English, visits six menus and restores automatic selection. The [two-player test](../../tests/e2e/browser-room.ts) requires `npm run build` first. It uses a temporary loopback server and two isolated browser contexts to check automatic language selection, hosting, switching, readiness and co-op entry. It uses test nicknames and local rooms only. After `npm run cloud`, run `npm run test:room -- --worker` to repeat locally with the bundled Worker and in-memory database. See [localization](LOCALIZATION.md) for catalog constraints.

### Sustained driving

Run the [endurance test](../../tests/e2e/endurance.ts) locally. Use the same browser and device for comparisons. Run one configuration at a time. By default, one player drives for 1 minute. Set `BAY_PLAYERS` to 1 or 6 and `BAY_MINUTES` to a whole number from 1 to 120. Omit `BROWSER_CHANNEL` to use Playwright Chromium. The hour-long tests run outside CI.

```sh
npm run build
BROWSER_CHANNEL=chrome BAY_MINUTES=60 BAY_PLAYERS=1 npm run bench:endurance
BROWSER_CHANNEL=chrome BAY_MINUTES=60 BAY_PLAYERS=6 npm run bench:endurance
```

The [driver](../../tests/fixtures/observe-session.ts) follows city blocks with keyboard events, including recovery after a collision. It observes the local car without writing its position. The six-player run uses three browser processes on one machine, six separate contexts, both languages and the packaged loopback server. Missing updates, a reconnect, an incomplete roster, a host change, a lost graphics context or a minute with no movement fails the test.

Each run replaces `artifacts/endurance/1-player.jsonl` or `artifacts/endurance/6-player.jsonl`. Check for a final `complete` record. Each minute contains a separate sample for each seat. Time values are milliseconds, heap and backing storage are bytes, and distance is an estimate in meters. FPS counts final canvas submissions, excluding offscreen passes. Set `BAY_REQUIRE_HARDWARE=1` to reject software and unidentified renderers on every seat. Use the field kit for GPU confirmations. For each seat, `longestGap` measures the longest completed submission interval and its end time. It separates time before the animation callback from time inside the callback through submission. Both parts are null for draws outside the callback. The open interval at the sample boundary also counts towards `maxGap`. Compare long tasks with the longest render pass and the largest gap between submissions. Use `taskStart` and `passStart` to see whether the longest task and pass overlap. `slowestProgramRead` records the slowest existing `getProgramParameter` call taking at least 8 ms, its numeric parameter and whether it ran inside a render pass. It is null when no call met that threshold. Start times are offsets from the sample start. A long task delivered late can have a negative offset.

Compare samples marked `gc` every 5 minutes and at the end. Forced garbage collection may affect the next interval. Check geometry, texture, buffer and program reference counts after revisiting the same route at the same quality. Initial growth can reflect newly visible assets. Repeated growth after identical visits merits a focused test. These counters do not measure total GPU memory.

### Compare renderer versions

When upgrading Three.js, review [embedded code and shaders](OPEN_SOURCE.md#embedded-code-and-shaders), then check the lockfile and the original license files in the installed packages. Run `npm run notices` and review `THIRD_PARTY.txt`. Browser smoke tests enter photo mode to force shadow rendering and resume driving. WebGL draw errors and shadow map warnings fail the test.

Build the baseline and candidate on the same hardware-accelerated device. Close other demanding applications. From the candidate directory run this command with a trusted baseline file path.

```sh
BROWSER_CHANNEL=chrome BAY_ROUNDS=5 npm run test:render -- ../baseline/SunsetBay.html
```

The [comparison script](../../tests/e2e/render-benchmark.ts) alternates versions on wet roads at sunset, at night in the rain and on dry roads in daylight. It uses a fixed random seed and simulation step, measures 180 frame intervals per drive in real time and compares the renderer, resolution, speed readings and gear changes. To catch duplicate lighting it stops if average brightness differs by more than 5 gray levels out of 255 when parked or driving. Inspect the originals manually.

The candidate must update outdoor world matrices exactly once per measured frame. `workP95` measures the 95th percentile duration of the game callback. `firstSteerMs` measures the time from a scripted right-turn input immediately before the callback to the end of the first callback with a turned front wheel. The test separately records the first nonzero speed reading. These timings exclude device latency and screen presentation.

Omit the path to measure only the current build. When the game detects software rendering, it starts at the lowest quality. Use hardware acceleration to compare all three presets.

Run `npm test -- tests/integration/street-view.test.ts tests/integration/environment.test.ts tests/integration/renderBudget.test.ts` to check per-instance culling, gaps between occluders, shoreline edges, hidden water, road texture sampling, unchanged index buffers, west-side instance colors and atlas coordinates, signal colors, near and far detail, automatic recovery and restoration after turning the camera. In the chapter five static scene, the reduced view must submit less than 16% of the original triangles and less than 35% of the original draws. These budgets exclude actors and effects. For an interactive comparison use the same build settings, save, browser, viewport and rendering backend. Check the dial, the first moving frame and completed world frames separately. A DOM update or an animation callback alone cannot establish when the driver saw a new image.

With a baseline and at least 5 rounds, each scene limits the increase in median P95 frame interval to 5% and the increase in median time to HUD to 10%. `artifacts/render/` holds first-round parked and driving images and a single `results.json` with data from all rounds. Inspect shadows, paint, reflections and distance detail. Compare first launch, frame rates, P95 intervals and worst stalls. Startup runs from page navigation to HUD appearance, including local shader compilation. Retest spikes in a fresh browser process. GPU, cache and refresh rate vary. Compare absolute frame rates only on the same machine.

### Measure software rendering separately

After `npm run cloud`, use `npm run test:software` to reproduce the single CI regression run. CI and `npm run verify:full` start six clients without heartbeat workers and switch directly to chapter five from the lobby. Before the transition, all six snapshots must agree on the same six online members and their host. The room may have elected a new host during setup. The test matches the host ID to its original join reply and fixes that seat for input, moving frames and co-op commands. The host must start, the speedometer must respond and all six players must enter the chapter within 24 seconds of the throttle input. For a shared CPU, measure drawing progress separately. After the host completes a moving frame and every passenger completes a frame, all six must complete another frame. Each must also have a completion in the second half of the observation period. Check at 24 seconds, then poll once per second if needed, with a shared 90-second limit. The measured room must keep those six identities online and the same host throughout. A second join at any point fails the test. The clients must agree on the co-op start. Logs give each seat’s first and latest completion times and frame count, plus host input, dial, launch request, stop, submission and completion times. This check has no FPS target.

All runs start with a single 750 ms press of W. On a shared runner, the previous frame may take longer to finish than the car takes to coast to a stop. Only the six-player CI check can use brief up-arrow inputs to maintain low speed. It requires an accepted start, a positive speed reading and a pending fence. It stops adding input once the fence clears, a moving frame is submitted, the car stops or 12 seconds have passed since W. Logs include the number of extra inputs. The test fails if the host starts twice, stops before submitting the first moving frame or reaches a checkpoint. All deadlines still run from the original key press. The eight-second benchmarks below use only W.

The hardware comparison rejects software or unidentified renderers. It reports animation callback intervals and the time to the first positive speed reading. For software rendering, build locally and run the following tests one at a time. Use only trusted baseline files. All three benchmarks alternate the order of the builds, default to 3 rounds and accept 1 to 10 rounds. Omit the path to run the current build alone.

```sh
npm run cloud
BAY_ROUNDS=5 npm run bench:solo -- ../baseline/SunsetBay.html
BAY_ROUNDS=8 npm run bench:six -- ../baseline/SunsetBay.html
```

The [software tests](../../tests/e2e/software-benchmark.ts) start fresh Chromium processes with SwiftShader and antialiasing enabled. They disable Web Workers in the game. They use the local room service, in-memory SQLite and a 120 ms delay per request. The single driver runs at 352 × 216. Six players share 3 browser processes with separate contexts and alternate languages. In the second half of the rounds, each process creates the guest context from the second group first. The host, languages and buffer sizes stay fixed. Each pair of clients in a process shares a buffer size of 448 × 260, 390 × 234 or 352 × 216. All clients must stay connected, accept the same chapter five start and complete at least 2 frames. This measures contention on one machine. Use the network tests for link conditions and migration.

The host holds W for about 750 ms. The [probe](../../tests/fixtures/observe-drive.ts) observes speed changes, shader links and the game's existing fences. It starts before chapter four. Returning to the lobby resets only the menu timestamp, so a draw from the previous chapter can still be identified at launch. The [metrics](../../tests/fixtures/performance.ts) count only draws started and completed in the 8 seconds after keydown. The first moving frame requires positive speed at submission. Its completion time includes the wait for a successful poll and does not measure physical display time. Compare the speedometer, submission and completion separately. Inspect each seat's longest interval and the longest silence including both window edges. An unfinished draw can hide a stall if only intervals between completed draws are counted. A passenger can enter the street early. `inFlightAtKey` records any draw already underway when the host pressed W, using offsets from that key press. It is excluded from throughput and the first completed frame in the window. For every seat, including parked passengers, `opening` splits the first completed frame into time before the first triangle draw, submission and the subsequent wait. `lastBusyMs` is the last observed timeout since submission. `pollGapMs` bounds the uncertainty between that poll (or submission) and confirmation. The interval can include scheduling delays. If no frame completes, `opening` is null. Compare time from navigation to filling all lobby names and to the host’s first moving frame to detect work shifted into startup.

Review `artifacts/solo/results.json` and `artifacts/six/results.json` separately. Mean FPS divides all completed frames by total seat-seconds. With a baseline and at least 5 rounds, the single-client test allows up to a 10% drop in both mean and median FPS and up to a 10% increase in median first moving frame time or P95 interval. Six-player times are diagnostic. Inspect outliers and repeat on the same idle machine. CI checks frame accounting, visibility, chapter launch and room invariants without relying on runner speed.

To measure variability, run `BAY_ROUNDS=8 npm run bench:six -- ./SunsetBay.html` after the build. This compares the same file against itself. Save the results before starting a separate comparison against the previous build. Keep failures and incomplete pairs. Each seat's `phases` object adds up the time before each completed draw, submission time, time up to the last unsignaled poll and the remaining gap until confirmation. Add `tailMs` for the full window. A late poll cannot tell you exactly when the GPU finished.

Use `BAY_ISOLATED=1 BAY_ROUNDS=2 npm run bench:six` to check whether sharing a browser affects the first frame. This starts six browser processes on the same machine and uses more memory. Seat pairs 1 and 4, 2 and 5, and 3 and 6 normally share a process. Compare their first and second completion times with `artifacts/six-isolated/results.json`. The room, language mix, creation order and resolutions stay the same. Keep results separate from the default stress test and from runs on independent devices. The quick-start variant writes to `artifacts/six-isolated-quick/`.

Use `BAY_QUICK_START=1 npm run bench:six` to reproduce a rapid chapter change. This skips the extra 1.4 seconds in the lobby and writes to `artifacts/six-quick/`. Compare like modes only. Inspect `slowestSubmission` for the time before submission began, the draw itself and the subsequent wait for fence confirmation. The draw duration includes submissions crossing the end of the window. Match these times to the same seat's `queries` for shader log reads and program parameter queries lasting at least 8 ms. Times are relative to the host's key press. The longest interval in `slowestGap` can refer to a different draw.

### Diagnose readiness timeouts

Start with `npm test -- tests/integration/lobby-connection.test.ts`. The server continues while the client pauses for 8.8 seconds. In separate cases a heartbeat or click runs before queued room messages. Under normal operation 8.5 seconds without messages still triggers reconnect. After a long stall allow queued messages one opportunity of up to 1.5 seconds. Explicit closure triggers immediate reconnect. Resume actions only on a new roster containing the local player.

Next run `npm run build` and `npm run test:room`. On LAN the English teammate holds the ready button while the Chinese host exits the car and returns to the lobby. Release only after seeing `On foot`. For the Worker case, run `npm run cloud` and then `npm run test:room -- --worker`. This case uses a normal click. Both paths require one ready command, visible readiness on both sides and a host able to start co-op.

| Last visible signal                                            | Check first                                                                                                               |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Roster unchanged during press                                  | Did the host exit and did the movement snapshot arrive?                                                                   |
| No `sent ready=true` after release                             | Check button replacement, WebSocket closure and queue congestion                                                          |
| Command sent but both clients have yet to show `2/true/false`  | Values mean online count, teammate ready and co-op started. Check server decisions, connection changes and snapshot order |
| Both clients show the guest as ready but the host cannot start | Check whether the guest can cancel readiness, the host roster marks the guest ready and the host button is enabled        |

Page crashes, connection closure and rejoining fail immediately. Retain relative times and state changes only. Avoid logging raw frames, invitation codes and tokens. Never auto-retry a button that toggles readiness.

### Reproduce stalls and slow departures

Run `npm test -- tests/integration/cloud-transport.test.ts tests/integration/presence-worker.test.ts tests/integration/cloud.test.ts tests/integration/lobby-connection.test.ts tests/integration/renderBudget.test.ts`. Simulated clocks cover late timeout callbacks, sustained outages, keepalive limits, concurrent ready and heartbeat traffic, cancellation and leaving during reconnect. Quality tests include single long frames, pause, automatic recovery and manual choice.

Build the Worker with `npm run cloud`, then run `npm run test:room -- --worker` to force SwiftShader. After both languages enter chapter one, a synchronous local request blocks the English teammate’s main thread for 9 seconds. The Chinese host must still see both players online beyond the 7.8-second threshold. The script checks resumed sync, one join each, a visible create button after leaving, separate server acknowledgments and zero remaining seats. Logs distinguish `sent leave` from `leave acknowledged` so you can investigate menu visibility separately.

Run `npm run test:room -- --fallback` with the same build to disable Web Workers on both pages. The test waits for a fresh sample from the English guest and blocks its main thread for 2053 ms followed immediately by another 9000 ms. It repeats the sequence on the Chinese host. In each case the peer must observe at least 10 seconds without a new sample, with no background renewals. Both clients must remain online with the same host, identities and chapter. The paused player must receive a roster with a new sample after resuming. A real outage in this mode marks the seat offline after 13 seconds. The seat still expires after 24 seconds.

Only the main thread is blocked. OS suspension can stop background workers too. Evaluate smoothness with successive frame intervals on the same device, resolution and view. Lobby entry includes asset loading and shader compilation.

### Controllers and vibration

`npm run gamepad:check` creates the offline diagnostic page `artifacts/gamepad-check.html`. Its controls are in Chinese. It uploads no readings, stores no device information and sends brief tests only on light or strong vibration clicks. The tool and game share [pad.ts](../../apps/game/input/pad.ts). `npm run test:gamepad` uses isolated simulated devices to check the page. `npm run test:browser` checks second-controller takeover, permission interruption, braking with both triggers held and moving off after releasing LT in the game.

1. Connect via USB or Bluetooth, focus the page and press a controller button. Record OS, browser version, connection, model and mapping support. Omit serial numbers. If the layout is unrecognized, switch to standard mode if the controller supports it.
2. Press RT and LT separately and together and check that released readings return to zero. Check sticks and buttons, switch devices and reconnect.
3. Use the three vibration controls in order from left to right for light vibration, strong vibration and stop. Record how each feels and whether vibration stops. An API response only confirms the command result. When the window loses focus, the page should pause the test and request a stop.
4. In the same browser test glancing contact and a sideways wall collision. Release steering, triggers and handbrake before switching controllers. Check keyboard control when the browser denies controller access.

See the [Gamepad specification](https://www.w3.org/TR/gamepad/), [device list and permissions](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/getGamepads) and [haptic actuators](https://developer.mozilla.org/en-US/docs/Web/API/GamepadHapticActuator).

### Six-player network tests

Start six independent lobby clients locally using the actual polling, reconnection, city snapshot and story protocols. The [test script](../../tests/scenarios/room-soak.ts) intercepts in-process `fetch` and routes requests to the built Worker and in-memory SQLite. It substitutes a minimal test interface for the game UI and uses 592 simulated city entities. It needs no public address, account, paid server or external database. Check browser rendering, direct WebRTC and production database latency separately.

```sh
npm run cloud
npm run test:soak
npm run test:soak -- --profile=interconnect
npm run test:soak -- --profile=serialized
npm run test:soak -- --profile=interconnect --seconds=10800 --seed=514
npm run test:soak -- --seconds=10800 --seed=903
npm run test:soak -- --seconds=600 --realtime
```

By default, CI simulates 540 seconds in 25 ms steps. Each seat hosts one round. `--seconds` accepts 75 to 86400 seconds. `--realtime` uses real timers. Reuse the seed to reproduce each seat’s disturbances. The default is 903. OS scheduling also affects real-time request order.

| Seat | Synthetic route         | Baseline round trip | Uniform one-way jitter | Sync loss probability |
| ---- | ----------------------- | ------------------: | ---------------------: | --------------------: |
| 0    | Local fixed A           |               42 ms |                  ±8 ms |                    0% |
| 1    | Interregional fixed A   |               92 ms |                 ±23 ms |                    1% |
| 2    | Interregional A to B    |              165 ms |                 ±45 ms |                    2% |
| 3    | Mobile B to C           |              275 ms |                ±105 ms |                    4% |
| 4    | International C to D    |              460 ms |                ±170 ms |                    7% |
| 5    | Long-distance roaming D |              790 ms |                ±330 ms |                   10% |

A through D denote hypothetical networks. These parameters test behavior and cannot establish real regional or carrier performance. The script samples uplink and downlink delays separately. For each sync it applies the listed loss probability, then chooses between dropping the request or the response with equal probability. This models application request or response loss. TCP retransmission is outside scope. Story acknowledgments also have targeted drops.

Each round progresses from readiness and start through six chapters, alternating endings. After the server accepts a checkpoint crossing, the script drops its acknowledgment and disconnects the host for 14.5 seconds. The other five must elect a successor and continue. The old host must return with the same identity. All six must agree on host, progress and ending and recover city frames. Rounds are about 90 seconds apart. If time is too short for another round, the script keeps the room in sync until the end. It then checks that all seats are empty after departure.

The log reports timing in milliseconds. `election` measures how long all five remaining players take to agree on a successor after disconnection. `recovery` measures how long all six take to agree on the roster, host and story after connectivity returns. `p95` is the 95th percentile of round-trip times for responses containing room snapshots, per seat. `lost` counts simulated link losses, `blocked` counts requests interrupted by the outage and `missingAcks` counts deliberately discarded story acknowledgments. The test fails unless `reconnects` equals the number of planned outages, `cycles`. For concurrent objectives, delayed commands from a former host and write conflicts during departure, see `npm test -- tests/integration/six-player-story.test.ts`.

#### Simultaneous route changes

CI also runs `--profile=interconnect`. After each co-op start all seats switch to their alternate synthetic routes. In-flight requests retain original delays. Across both groups uplink takes 16 to 514 ms, downlink 28 to 603 ms and one-way jitter ranges from ±8 to ±116 ms. See `routes` in the script. Replace random loss with two consecutive drops of sync requests or responses, distinguishing `lostUp` and `lostDown`. Each round drops uplink for three seats and downlink for three at the application layer.

`switchMs` measures from the switch until the host receives a fresh response and all five teammates apply city frames generated after the final loss. Each round also checks co-op progress, host disconnection and reconnection with the original identity. Finally check total reconnects, rotation and cleanup.

At the first driving checkpoint in each round, this profile also drops the first two submissions (`droppedClaims`). The third reaches the server and advances the story, but its response never arrives. The client must learn of the new revision from a roster and cancel the obsolete request before its 5.3-second timeout (`retiredClaims`). All six seats and the host must remain stable before the planned host outage. For focused cases, run `npm test -- tests/integration/cloud-transport.test.ts`.

After host migration, hold one player's polls until another player starts driving in chapter five. The delayed player must go directly from revision 8 to 10. Count one verified jump per round (`skippedStarts`). Compare all six current snapshots, since polling can miss revision 9. Accept only the expected chapter entry or its immediate driving start in the same run. A different gate, retry, chapter or ending fails the check. The time limit for this transition remains 9 seconds.

#### Queued movement requests

With `--profile=serialized` each of the six uplinks admits one sync every 1,250 ms after the room fills. The simulated link adds 200 to 335 ms per round trip. A cancelled request keeps its reserved slot. Commands and exits bypass the queue. This profile replaces random loss with queueing and keeps the missed checkpoint reply and host outage in every round. CI checks that every seat experienced queueing and that its longest wait (`maxQueue`) plus 335 ms stays below the 5,300 ms deadline.

For a focused reproduction run `npm test -- tests/integration/cloud-backpressure.test.ts`. Only two of the six connections are limited. One case uses an 800 ms round trip. The first guest arrives after 5.5 seconds and the remaining four arrive 6 seconds later. The tests check position age, continuity on the other four links and the update rate after recovery. A sudden slowdown can still time out requests already in flight.

#### Real regional verification

Proceed only with consent and available free connections. Use six independently connected devices. Record coarse region, carrier, access type, version, language and direct connection status per seat. Disable artificial latency. A shared exit, multiple tabs or a VPN cannot demonstrate multiple carriers.

Fill one room and confirm capacity and readiness. In chapter two, have one guest switch networks. Disconnect the host for about 12 seconds while the other five stay online and reach chapter three. Record host handoff time, identity confirmation after network restoration, time to shared progress on all six and final departures. Rotate hosts and compare Chinese and English UI. Check remaining free allowance before extending. Exclude codes, tokens, exact addresses and raw network frames.

Run `npm run field:check` and open `artifacts/field-check.html` offline alongside the game. Use one copy per seat. Agree on a four-digit test number unrelated to the room, the host seat, and common region and carrier labels. Keep the game in the foreground. If you use a second device to record, connectivity events describe that recorder only. Use a shared cue to mark the host going offline and coming back. The other five mark the handoff and chapter three before restoration. Save a JSON file per seat before refreshing, even on failure.

Open the coordinator panel and select all six files for one round. The recorder rejects mixed versions, batches, hosts and duplicate seats. It compares the successor and ending, and reports elapsed times from manual observations on each device. It flags missing confirmations, a host outage outside 10 to 15 seconds, or fewer than two regions, carriers or languages as incomplete. It cannot verify the reported networks or read the game. It uploads nothing. Treat backgrounded timers with caution. Use a new number for each rotation.

### Measure driving on six devices

1. Run `npm run field:kit`. On a trusted LAN, start `node artifacts/field/RoomServer.mjs --lan` on the host. Open the same LAN address printed by this process on all six devices. Press **L** and use **LAN server** to create or join one room. This needs no public service. Stop the server with **Ctrl+C** after testing. The regular game and release packages omit the recording panel.
2. Park all six cars in the same chapter or in free roam. Open **Driving test** in the menu. Enter a fresh four-digit run number unrelated to the room code and assign distinct seats 1 through 6. Confirm only if the physical device runs one seat. Select **Arm** and resume. On a shared cue hold **W**, **↑** or the touch throttle. Match hold time, route and graphics settings. Each device starts an 8-second window at local input. Stay in the foreground without pausing or changing chapters.
3. Reopen the menu and choose **Save JSON**. Open `artifacts/field/field-check.html` offline, expand the coordinator panel and select six `drive-*.json` files under **Driving test**. Records contain the build fingerprint, run number, seat, language, chapter, room status, renderer category, active quality tier, counts and relative timings. The recorder uploads nothing and stores no player identifiers, addresses, GPU names or absolute times. Match the build, run and chapter. Import files of the same format together. Each device uses its own clock.
4. Compare the first dial change, first moving submission, first observed GPU completion, slowest submission and longest silence. P95 uses submission intervals. Software rendering reuses the game’s fences. The kit polls hardware fences at the next draw without waiting. Several frames can be confirmed together. Confirmation time includes the polling delay and does not measure screen presentation. For the worst interval between successive confirmations, `details.gap` records its end relative to local input, the longest stretch outside the game’s animation callback during that interval and the number of submissions in it. A callback pause can include GPU contention, browser scheduling or other work. Keep older formats in separate batches. Compare submission-only records separately. Check for changes in the active quality tier. The hardware indicator requires six usable records with recognized hardware and confirmed motion. A masked renderer is inconclusive.
5. Room state is sampled about every 200 ms and brief changes may go undetected. Keep the files and repeat after missing players, backgrounding, pauses, disconnects, host changes, failed probes or missing launches. Device independence is self-reported. The tool cannot verify physical devices or establish that all six records came from the same room. Use the manual recorder above for separate disconnect and host migration trials.

After building the kit, run `BROWSER_CHANNEL=chrome npx --no-install playwright test --project=field-hardware` on an accelerated machine to rehearse the full workflow. This local check launches six clients, starts the first co-op chapter in both languages, drives from rest and checks the six exports offline. It writes `artifacts/field-hardware.json` and leaves device independence unconfirmed. A separate offline page feeds slow callback timestamps to the quality controller. It checks the viewport, photo framing and window resize at a pixel ratio of 1.25. Only the six-player test supplies timing data. Use six physical devices for a field trial.

### Sprint and network timing

`npm run replay` tests the [recorded sprint trace](../../tests/scenarios/sprint.json) under two loss and jitter profiles, 1,000 runs each. Check baseline completion first and compare `finished`, `rejected` and `missing` before and after changes. Each profile uses the same sequence of seeds. With 5% loss and up to 300 ms of jitter, at least 999 runs must finish. With 12% loss and up to 600 ms, at least 990 must finish. Any missing sample or a result below either threshold fails CI. Check trace and rule changes before adjusting thresholds.

### Local release packages

After `npm run verify`, run `npm run release:pack` to compare a fresh build with the tested files and package them if they match. Install `zip` and `unzip` first. Look in `artifacts/release/` for the standalone game, two ZIPs and `SHA256SUMS`. See the [release guide](RELEASING.md).

## Troubleshooting

- If `RoomServer.mjs` is missing or the homepage returns 503, run `npm run build` and confirm server and HTML are together. Opening `apps/game/index.html` loads a template without injected scripts.
- If port 8787 is busy run `PORT=8790 npm start` on macOS or Linux. In PowerShell run `$env:PORT='8790'` followed by `npm start`.
- If the HUD appears over a blank scene check developer tools for WebGL 2 and shader compilation errors and confirm hardware acceleration.
- If silent, click the scene or press a driving key to let the browser start audio. Then check mute with **V**.
