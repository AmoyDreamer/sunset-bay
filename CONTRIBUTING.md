# Contributing to Sunset Bay

**English** · [简体中文](CONTRIBUTING.zh-CN.md)

Start with [local development](docs/en/DEVELOPMENT.md). [Architecture](docs/en/ARCHITECTURE.md) explains how the game runs. The [test map](docs/en/DEVELOPMENT.md#test-map) lists tests by module.

## Report a problem

Report security issues [privately](SECURITY.md). By submitting original work, you agree to license it under the [project MIT license](LICENSE). Identify third-party material separately and preserve its license and attribution. Before including third-party code, artwork or screenshots, check the [licensing and distribution guidelines](docs/en/OPEN_SOURCE.md) and confirm you have permission to contribute them.

Describe the shortest way to reproduce the issue, what you expected and what happened. Include the game version, OS, browser version, input device and mode of play (offline file, Same browser, LAN or online room).

- For graphics issues, give the viewport size, quality level, weather, district or venue and a screenshot or the first console error.
- For multiplayer issues, include player count, whether you were the host, whether direct connections were enabled and, for disconnects, what you did before and after. Redact codes, invitations, session credentials and network addresses.
- For save issues, say whether you started a new game or loaded a save. Back up the original. Share only the fields needed to reproduce the issue and replace personal details with fictional data.

## Commit identity and history

Commits retain author and committer details. Copy your `noreply` address from GitHub email settings. Run `git config --local user.email` followed by that address in this repository. Check that `git config --local user.name` returns a name you want to make public. An open pull request can generate a test merge under a different identity.

- Before committing, run `npm run check:identity` to check the email addresses Git will use for the author and committer. Use GitHub privacy addresses for co-authors, sign-offs and reviewer credits too.
- Before pushing, run `npm run check:history` in a full checkout to check the current commit and its ancestors, including identities, messages and historical files. Deleting a file leaves earlier copies in Git. For shallow clones run `git fetch --unshallow` first. Players using a source ZIP can skip Git checks.
- Branch from this repository’s current main. Keep other projects’ root commits and historical archives out of the branch. If you discover an email or credential issue, stop the push and follow the [security guide](SECURITY.md). CI runs after a push and cannot recall data already sent.

### Protect this clone

Run `npm run privacy:install` from a trusted checkout to install or refresh the local `commit-msg` and `pre-push` hooks. Review the installer and the checks before running it. They use a snapshot under Git’s hooks directory and require Node.js 26 on your path. They leave custom hook paths and unrelated hooks alone. Reinstall after updating the checks or the media inventory. To uninstall, remove only these two installed hook files and the adjacent `bay-privacy` directory.

The first hook checks Git’s effective identities and the proposed message. The second checks the actual objects and destination names for the entire push, even when you push another branch or a tag. A rejected push leaves your work intact. Local hooks can be skipped and cannot intercept GitHub-generated merges. Before merging, follow the [maintainer checks](docs/en/OPEN_SOURCE.md#check-merged-pull-requests).

## Prepare a change

Use Node.js 26 at the repository root. Run `npm run check:source` and install dependencies with `npm ci --ignore-scripts`. Keep changes focused. For a bug, add a failing Vitest case in `tests/integration/` or a Playwright Test scenario in `tests/e2e/` before verifying the fix.

- Use strict TypeScript and ES modules, UTF-8, LF and two spaces. Follow Oxlint and Prettier settings. Format selected files with `npx prettier --write modules/simulation/sim.ts tests/integration/sim.test.ts`, substituting your own paths. Running `npm run format` reformats every non-ignored file in the project.
- Edit sources, templates and build scripts. Update `package-lock.json` with dependency changes. Leave `node_modules/`, `SunsetBay.html`, `RoomServer.mjs`, `dist/`, `artifacts/`, local configuration and credentials out of commits.
- Preserve existing saves, make sure pausing and resuming still work, and prevent duplicate rewards. Check room rules against both in-memory rooms and the Worker, including reconnects, late packets and duplicate submissions. Check `tests/fixtures/room-db.ts` when adding a migration.
- Preserve offline single-file play. Document sources, licenses and processing for new assets. Update [credits](assets/CREDITS.md), [third-party notices](THIRD_PARTY.txt) and embedded build notices as needed.

## Maintain bilingual documentation

- Find both pages in the [documentation index](docs/README.md). English is the default. Root documents, the documentation index and asset credits use the `.zh-CN.md` suffix for Chinese. Guides use matching filenames under `docs/en/` and `docs/zh-CN/`. Add new guides to both indexes. Place a relative link to the matching page below each top-level title. Keep body links in the current language.
- Translate every paragraph, table, image description and instruction. Keep heading levels, lists, code, numbers and link targets aligned. Localize destination anchors. Review menu labels, conditions, warnings and step order. Match form fields and option order too. Keep a single English `AGENTS.md` and preserve original licenses. After changing credits run `npm run notices` and inspect the diff.
- After installing dependencies, run `npm run check:docs`. It checks document structure, local links, anchors, npm script names and the recorded hashes of both versions. It compares external link destinations without fetching them. Check each paragraph against the other language and the source code. Run the documented steps when possible. A matching hash alone cannot establish that a translation is accurate. After updating the review records, run `npm test -- tests/integration/docs.test.ts` to compare the player guides with game data, including chapter titles, map destinations, rewards and time limits.
- Format the changed files first. After reviewing both versions, update a specific record with `npm run docs:sync -- README.md`. Pass multiple English paths if needed. For a one-sided typo fix, verify the other language is still correct and append `--reviewed`. Use the [English pull request template](.github/pull_request_template.md) by default. For the Chinese form, use the `template=zh-CN.md` query parameter. Synchronize both templates with `npm run docs:sync -- .github/pull_request_template.md`. Run `npm run check:docs` again and commit the two versions with `docs/translations.json`. CI checks without rewriting fingerprints.

## Verify and review changes

For a public repository, follow the [protected branch workflow](docs/en/DEVELOPMENT.md#public-maintenance). Check email privacy before opening a pull request, preserve attribution and wait for required reviews and checks.

During private preparation, maintainers follow [local review and merge](docs/en/DEVELOPMENT.md#review-and-merge-without-a-pull-request). Start with `npm run review:prepare`, inspect the commits, then choose `npm run merge:local` for a local fast-forward or, with explicit push authorization, `npm run merge:doctor` and `npm run merge:safe` for a private GitHub origin. Leave existing pull requests intact. Do not open a new one for this path.

Run `npm run verify` for static checks, Vitest on Node and workerd, all three build outputs and smoke tests. Add checks appropriate to your changes.

| Change                        | Suggested evidence                                                                                                                                                                                   |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Graphics, menus or input      | Install a browser with `npx playwright install --only-shell chromium` on first use, then build and run `npm run test:browser`. Include before and after screenshots from the same camera or viewport |
| Multiplayer, sprint or timing | After building the page, server and Worker, run `npm run test:room`, `npm run test:room -- --worker` and `npm run replay`. Compare the results and reproduce the flow in two windows                 |
| Distribution and packaging    | Install `zip` and `unzip`, then run `npm run release:pack`. See [Releasing](docs/en/RELEASING.md)                                                                                                    |

Describe the player’s problem, scope, steps to reproduce and verification. List commands, outcomes and any untested devices or modes. Explain how changes to saves, the room protocol or the database schema affect players and operators. Update the [player](docs/en/PLAY.md) or [multiplayer](docs/en/ONLINE.md) guide when controls or rules change.
