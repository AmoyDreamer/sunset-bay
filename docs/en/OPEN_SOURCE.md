# Pre-publication review

**English** · [简体中文](../zh-CN/OPEN_SOURCE.md)

Review a specific commit and the files built from it. Repository visibility, software releases and site deployment are independent decisions.

## Rights and assets

| Distributed content                      | Source and license                                                                                                                            | Distribution requirements                                                                                                                                        |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Original code                            | [Project MIT license](../../LICENSE)                                                                                                          | Retain copyright and the full license. Apply MIT only where you have the rights to do so.                                                                        |
| Three.js and included extensions         | [Three.js](https://github.com/mrdoob/three.js) under MIT                                                                                      | Keep the full license in the page. The Worker embeds the same page.                                                                                              |
| LAN WebSocket server                     | [ws](https://github.com/websockets/ws) under MIT                                                                                              | Keep the complete project and ws notices in the server script.                                                                                                   |
| Triangulation code in Three.js           | [Mapbox Earcut 3.0.2](https://github.com/mapbox/earcut/blob/v3.0.2/LICENSE) · [ISC](../../licenses/earcut.txt)                                | Retain the full notice in the standalone page, the page embedded in the Worker and both ZIP inventories.                                                         |
| Queue adapted by ws                      | [async-limiter](https://github.com/STRML/async-limiter/blob/v1.0.1/LICENSE) · [MIT](../../licenses/async-limiter.txt)                         | Keep the upstream notice in the LAN server script and both ZIP inventories.                                                                                      |
| Barlow Condensed                         | [The Barlow Project Authors](https://github.com/jpt/barlow) under [SIL OFL 1.1](https://openfontlicense.org/open-font-license-official-text/) | Embed the unmodified Fontsource WOFF2 with the software. Keep the authors’ notice and complete OFL. The font remains under OFL. Do not sell the font on its own. |
| Sky and road                             | [Poly Haven assets](https://polyhaven.com/license) under CC0. See [credits](../../assets/CREDITS.md) for authors and processing               | Retain sources. Use only the assets themselves. Do not assume previews, logos or page text are CC0.                                                              |
| Screenshots, procedural models and audio | In-game captures in this repository and code-generated content                                                                                | Inspect images, metadata and visible branding. Retain applicable licenses for included third-party components.                                                   |

The project’s [MIT license](https://opensource.org/license/mit) excludes independent third-party works such as fonts. Install build, test and analysis tools separately. Review licenses again if bundling tools or new libraries. Scanning cannot determine the uploader’s rights or clear the game name, trademarks or likenesses.

Check new assets for original source, author, license version, modifications and applicable reserved names. Review manually before updating [file fingerprints](../../assets/inventory.json). After a dependency or credit change, run `npm run notices` and review the [third-party notices](../../THIRD_PARTY.txt) line by line. The command preserves approved asset fingerprints. Players can open **Credits and licenses** in Settings, even offline. Inspect copied and adapted code in dependencies. Compare each notice in `licenses/` with its versioned source before reviewing the SHA-256 test pins and the distributed files.

Keep the shared attribution in the [asset credits](../../assets/CREDITS.md) identical in both languages, between the language switch and `---`. Write localized explanations below the separator. The inventory contains the original license texts and one copy of the shared attribution. Both ZIP packages include the two guides as separate files.

### Embedded code and shaders

The review covers Three.js r187, including the 109 shader chunks and 18 shader library files under [the renderer](https://github.com/mrdoob/three.js/tree/r187/src/renderers/shaders). Check code shipped as strings even when the GPU never runs it. The game’s shader materials and compile hooks live in `apps/game/render` and `apps/game/gameplay/life.ts`. The noise in `lens.ts` uses the interleaved gradient noise formula described by Jorge Jimenez.

- The ray-to-segment distance routine in `Ray.js` credits [Geometric Tools](https://github.com/pmjoniak/GeometricTools/blob/ae6e933f9ab3a5474d830700ea8d9445cc78ef4b/GTEngine/Include/Mathematics/GteDistRaySegment.h). Retain David Eberly’s credit and the [Boost Software License 1.0](../../licenses/geometric-tools.txt).
- The physical lighting shader adapts [LTC polygonal lighting](https://github.com/selfshadow/ltc_code/blob/31e5e96b54f98f33098f8503003119ba2231a1c6/webgl/shaders/ltc/ltc_quad.fs). Keep the paper citation, conditions and disclaimer in the [LTC notice](../../licenses/ltc.txt).
- Three.js adapts `D_Charlie` and `V_Neubelt` from [Filament](https://github.com/google/filament/blob/4ba9a34739acd325f3fad13cbd5fde3ca8b33eac/shaders/src/surface_brdf.fs). Keep the adaptation credit and [Apache 2.0 terms](../../licenses/filament.txt). For the EON diffuse model, we also retain the [reference implementation’s](https://github.com/jamportz/EON-diffuse/blob/3745d9b895316b585451a4ba541a7f3015cdf6bd/main.glsl) [MIT notice](../../licenses/eon.txt) as a precaution.

The game does not enable [dithering](https://github.com/mrdoob/three.js/pull/11076#issuecomment-290235904), [transmission](https://github.com/mrdoob/three.js/pull/21884) or tone mapping, including [AgX](https://github.com/mrdoob/three.js/pull/27366#issuecomment-1858811094) and [PBR Neutral](https://github.com/KhronosGroup/ToneMapping/blob/180b1a7bddec33f73fe41712a2963cc3ad8e5547/.reuse/dep5). We could not confirm separate redistribution terms for the dithering example MslGR8. The [Vite build](../../vite.config.ts) omits the unused implementations without editing the installed dependency. Review sources and licenses before enabling these features or upgrading Three.js.

Run `npm test -- tests/integration/distribution.test.ts` and `npm run verify:full`. Check the notices in the offline page, the page served by the Worker and both ZIP inventories. Compare the retained shader code and active rendering with the reviewed build.

## Check source and builds

Run the following in a clean main checkout with Node.js 26, npm, zip and unzip. Audits require the npm registry.

```sh
npm run check:source
npm ci --ignore-scripts --no-audit
npm audit --audit-level=moderate
npm audit signatures
npm run verify
npm run release:pack
```

- The Git index check rejects force-added local configuration, symbolic links, unapproved file types and archives. Keep `wrangler.json`, `wrangler.jsonc`, `wrangler.toml` and machine-specific settings outside the repository. The history check also flags deleted local settings, test reports and generated game files. In a source archive without Git you can still verify the lockfile, notices, assets and builds. Never package the entire working directory.
- Every npm tarball URL must point to the official registry and match the package name and version in the lockfile. Check SHA-512 integrity and review install hooks. CI disables dependency install scripts and audits development dependencies too. Run the signature check separately for packages installed on the current platform. Check provenance and known advisories separately.
- A version-specific npm override makes Miniflare use the LAN server’s patched `ws` package. When updating Miniflare, remove the override and check the installed versions with `npm ls ws --all`. Run the full audit and Worker tests again.
- Before installation CI runs pinned Gitleaks on an index export. It scans release ZIPs recursively before upload. The scanner is verified by SHA-256 and findings stop the run without echoing values. A separate scan covers history reachable from HEAD including content added then deleted. Review other remote refs, releases and attachments separately. Check origins when changing dependencies, tools or assets.
- Packaging extracts each ZIP into a separate empty directory and checks that the guides in both languages link to files in that archive. The LAN package runs `node scripts/check-lan.mjs` on loopback only. The cloud package runs `node scripts/check-worker.mjs` with an in-memory database. See [Worker self-test](WORKER.md). Follow the [full release process](RELEASING.md) for browser and impaired-network cases. Exercise multiplayer in local test environments only.

When replacing an image, check its source and license and update the asset inventory. Review the files in Git history separately. Allow public email addresses only on verified copyright lines in licenses. If an upgrade to ws or its embedded code changes attribution, compare it line by line with the upstream license before updating the line fingerprint in `tools/checks/check-deployment.ts`. Preserve required credits and avoid allowing an entire email domain.

## Independent source baseline

In a full clone, run `npm run check:history` to require a single root commit and check commit metadata and files. To pin the root, obtain its full ID from an independently verified source. Run `git config --local sunsetbay.root "$TRUSTED_ROOT"` using that ID, or set the environment variable `BAY_HISTORY_ROOT`. Before enabling GitHub Actions, set the repository variable `BAY_HISTORY_ROOT` to that same ID. Without an independent pin the check can infer a common root but cannot detect a complete replacement with an unrelated single-root history. CI also runs Gitleaks. You can install, build and test the source ZIP without Git metadata.

In a complete, current, independent clone also run `npm run check:history -- --all-refs`. It checks locally visible branches, remote-tracking refs, tag messages and commit identities. It reads historical blobs directly, including deleted files and changes shown as binary. Compare `git ls-remote --refs origin` with local refs. Review pull requests outside the local checkout, discussions and other web content separately. CI checks the current commit and ancestors by default to keep unrelated branches out of routine verification. For each annotated tag, verify that the recorded name matches the reference and that the target is a commit. Nested tags require separate review and fail this check.

Before changing visibility, recheck all refs, PR conversations, Actions logs and artifacts. Confirm authorship, licensing and asset permissions. Review [saves and multiplayer privacy](PRIVACY.md), configure a working reporting channel and check every user-visible link. After publication verify documentation, builds and downloads while signed out. Repository visibility is independent of npm’s `private` publication guard.

## Check merged pull requests

Use the [local merge path](DEVELOPMENT.md#review-and-merge-without-a-pull-request) during private preparation. After publication follow the [protected branch workflow](DEVELOPMENT.md#public-maintenance). Keep auditing previous pull requests separately. The disappearance of `refs/pull/*/merge` does not establish that an old test commit is gone. Verify known IDs using authenticated access and a readable control commit. Keep identifiers and raw responses out of public records.

Preserve attribution with a GitHub `noreply` address. [Email privacy](https://docs.github.com/en/account-and-profile/how-tos/email-preferences/setting-your-commit-email-address) covers web edits and merges across the account. [Push blocking](https://docs.github.com/en/account-and-profile/how-tos/email-preferences/blocking-command-line-pushes-that-expose-your-personal-email-address) checks the latest commit’s author against private account addresses. Neither retroactively changes Git objects.

Before merging, verify the approved head and base, required checks and the exact author and committer. Prefer a fast-forward to the reviewed commit when repository rules permit. If you need a local merge, inspect the resulting commit and test its tree before pushing. Do not use a hosted merge method that cannot guarantee the intended identity. Never bypass repository rules. See [local protection](../../CONTRIBUTING.md#protect-this-clone).

After merging and before publication, use a fresh full clone with the intended repository as the GitHub CLI default. Run this read-only audit from a trusted checkout with an authenticated GitHub CLI and a shell that propagates pipeline failures. Keep credentials outside Docker. Do not log or upload the JSON.

```sh
git fetch origin --tags
npm run check:history -- --all-refs
gh api --paginate --slurp 'repos/{owner}/{repo}/pulls?state=closed&base=main&per_page=100' | npm run check:pulls
```

The last command checks the closed PR titles and descriptions and requires each recorded merge commit to be reachable from the freshly fetched main branch. A replaced merge can remain accessible through a [pull request](https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request) even when all Git refs pass. Review open PRs, comments, reviews and timeline events separately. A missing or unexpected reference requires investigation. Pause publication or, if already public, pause affected merges and releases until resolved. For sensitive information, follow [GitHub’s removal guidance](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository). Provide identifiers and the type of data only. After remediation verify the PR, timeline and old commit endpoint again.

## Repository settings at publication

- [Changing visibility](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/setting-repository-visibility) can expose earlier Actions logs. Review the run list in GitHub, including reruns and downloadable files. Check the repository description, website field, releases and draft releases too.
- Check [rule availability](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets) for the current plan and visibility. Before accepting changes, protect `main` from force pushes and deletion, require pull requests and restrict release tag creation to maintainers. Block tag updates and deletions. After an authorized test run, require `verify` from the trusted workflow. Confirm enforcement after changing visibility. Pause merges if the protections are unavailable.
- With separate approval and confirmed zero additional cost, enable the [dependency graph and Dependabot alerts](https://docs.github.com/en/code-security/getting-started/github-security-features). Keep automatic security and version update pull requests off unless separately approved. Check costs before enabling scanning or CI.
- Once public, obtain approval to enable [private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability) and confirm the reporting option appears under **Security**. Keep the [security policy](../../SECURITY.md) up to date.

## Verify the source archive

After a full clone and review of remote branches and tags, use a verified [Gitleaks CLI](https://github.com/gitleaks/gitleaks) to scan history locally. Confirm HEAD is the intended commit, the working tree is clean and you have built its release packages using the commands above. The example writes the source ZIP to a temporary directory and scans the existing packages. It does not push or publish anything.

```sh
set -eu
test -z "$(git status --porcelain)"
test "$(git rev-parse --is-shallow-repository)" = false
git for-each-ref --format='%(refname)' refs/remotes refs/tags
npm run check:history -- --all-refs
gitleaks git . --log-opts=--all --redact=100 --ignore-gitleaks-allow
out=$(mktemp -d)
git archive --format=zip --prefix=source/ --output="$out/source.zip" HEAD
gitleaks dir "$out" --max-archive-depth 3 --redact=100 --ignore-gitleaks-allow
gitleaks dir artifacts/release --max-archive-depth 3 --redact=100 --ignore-gitleaks-allow
```

Git diff scans can miss files inside archives. Scan ZIPs, release attachments and logs separately. Review author emails, commit messages, links, screenshots and deployment identifiers. Extract the source into an empty directory, compare the paths and file contents with the reviewed commit, then install dependencies and repeat the build and tests there.
