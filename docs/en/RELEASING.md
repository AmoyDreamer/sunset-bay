# Releases and rollback

**English** · [简体中文](../zh-CN/RELEASING.md)

When GitHub Actions is enabled, the [workflow](../../.github/workflows/ci.yml) verifies PRs targeting main, pushes to main, stable three-part version tags and manual runs. This workflow publishes a GitHub Release only for a tag push. Repository visibility controls downloads. Operators manage the playable site, online rooms and production database separately from releases.

## Permissions and costs

- Normal pushes, PRs and manual verification use standard Linux runners, read-only repository access and temporary test data. Verification has a 20-minute limit. Regular builds package and test on the runner without uploading screenshots, log files or game packages as artifacts. The service may retain job logs.
- The release job has a 5-minute limit. Only pushing a new annotated tag for a stable version can publish a release. The tag must match the package version and point to the exact reviewed tip of remote `main`. A manual run only verifies the build. Before publication, use the protections available on your account to restrict branch updates, tag creation and releases. The name inside the tag object must match the pushed tag. Point the tag directly at the commit.
- During private preparation the [Dependabot configuration](../../.github/dependabot.yml) caps ordinary version-update PRs at 0 to avoid automatic builds. Security updates are separate. Verification still runs npm audits. Opening collaboration leaves both settings unchanged. Obtain separate approval before enabling automatic PRs.
- Private workflows use account allowances. For any repository, confirm authorization and check remaining compute, storage and billing limits before enabling automation or rerunning jobs. If you cannot confirm zero extra cost, keep verification local. Configure account spending limits separately from timeouts and short retention.

## Naming and history

- Run `npm pkg get description keywords` at the repository root. Use the English `description` from [package.json](../../package.json) for GitHub **About** and its `keywords` for **Topics**. Compare the text and topic set after saving. Leave the website field empty to keep hosting separate. GitHub stores these settings separately from the source.

- Show only the game title for the selected language. Preserve paths, package names, save keys, multiplayer protocols and existing download filenames. Use just the tag, such as `v1.0.0`, for the release title. Write the release notes in English and link to the matching Simplified Chinese changelog. Keep each language on its own page. The tag workflow follows this convention. Review its generated text before publishing.
- Use the version from [package.json](../../package.json) for the game, Worker and archive names. Check the [changelog](../../CHANGELOG.md) and lockfile against that version. Identify a rollback target by commit and checksum.
- Treat saves, multiplayer protocols and service interfaces as compatibility boundaries. Increment the patch for compatible fixes, minor for compatible features and major for breaking changes with migration instructions. See [Semantic Versioning](https://semver.org/).
- Edit the Release directly for display titles or descriptions. For software changes publish a new version, keeping original tags, downloads and hashes. See [Managing GitHub releases](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository).

## Reproduce locally

Use a full Git clone on Linux or macOS with Node.js 26, npm, zip and unzip. These commands follow the order of the main checks in CI. The audit, initial dependency installation and browser download require network access. For the separate Gitleaks scans, see the [pre-publication review](OPEN_SOURCE.md).

```sh
npm run check:history
npm run check:source
npm ci --ignore-scripts --no-audit
npm audit --audit-level=moderate
npm run check:docs
npm run verify
npm run replay
npm run test:soak
npm run test:soak -- --profile=interconnect
npm run test:soak -- --profile=serialized
npx playwright install --only-shell chromium
npm run test:e2e
npm run test:software
npm run release:pack
npm run check:deployment -- --release
```

On new Linux machines missing system dependencies, run `npx playwright install --with-deps --only-shell chromium`. The offline page must be under 3 MiB and the gzipped Worker under 2 MiB. `npm run release:pack` rebuilds the page, LAN server and Worker in a temporary directory and compares them byte for byte with the tested files. A mismatch stops packaging. Run `npm run verify` again and investigate any persistent differences. Packaging also checks ZIP contents, extracted guide links and deployment addresses. Select only the four files for this build from `artifacts/release/`.

| File                          | Purpose                                                                                                   |
| ----------------------------- | --------------------------------------------------------------------------------------------------------- |
| `SunsetBay.html`              | Single-file offline game for a WebGL 2 browser                                                            |
| `sunset-bay-1.0.0.zip`        | Offline page, LAN server, macOS launcher, bilingual player and multiplayer guides, self-test and licenses |
| `sunset-bay-worker-1.0.0.zip` | Worker with embedded page, D1 SQL migrations, bilingual guides, self-test and licenses                    |
| `SHA256SUMS`                  | SHA-256 hashes of the three files above                                                                   |

Put all four files together and run `sha256sum --check SHA256SUMS` or on macOS `shasum -a 256 -c SHA256SUMS` in that directory. The tag identifies the source commit, including build scripts, assets and the lockfile. Install dependencies from the lockfile before rebuilding. Keep installed dependencies, builds and runtime data outside version control.

To check reproducibility, rebuild the same commit in a separate directory using the same operating system, Node.js, dependencies and ZIP tools. Compare the two `SHA256SUMS` files. The packager uses a fixed UTC timestamp and file permissions for ZIP entries. Only `Start-LAN.command` needs the executable bit. The timestamp inside the ZIP does not indicate the release date. Use the manifest published with the particular release to verify downloads.

## Emergency release

Local export and recovery drills work in either visibility mode. **Live emergency publication requires a private origin.** For a public origin, retain the local candidate until the [tag workflow](#from-commit-to-release) is authorized and available. Keep all required checks in place.

Use a trusted clean checkout of the intended commit, Node.js 26 and the [local Docker environment](DEVELOPMENT.md#run-ci-locally-with-docker). Keep existing branch and tag protections. The following commands need no GitHub credentials. Package installation and auditing still require internet access. After export, set `RECEIPT` to the digest printed by the successful run and keep that value separately.

```sh
npm run release:prepare
npm run release:local
npm run release:verify -- "$RECEIPT"
npm run release:drill -- "$RECEIPT"
```

### Choose a path

`npm run release:prepare` reports the route without building. `npm run release:auto` runs the full local checks on either path. The local path also exports the packages. The hosted path stops at handoff to the authorized tag workflow below. Neither path pushes refs, starts Actions, publishes or deploys. Use `npm run release:local` to request an export directly.

Both planning commands accept an optional account review, for example `npm run release:prepare -- "$REVIEW"` or `npm run release:auto -- "$REVIEW"`. Use a local JSON file outside the checkout. Replace every example value with current dashboard figures, the exact repository and a UTC timestamp. Confirm a zero overage budget with blocking enabled and check the current [Linux rate](https://docs.github.com/en/billing/concepts/product-billing/github-actions). Never place credentials in the file.

```json
{
  "repository": "owner/repo",
  "checkedAt": "2026-12-25T12:00:00Z",
  "includedUSD": 12,
  "usedUSD": 12,
  "linuxUSDPerMinute": 0.006,
  "freeStorageMiB": 400,
  "zeroBudgetBlocksUsage": true
}
```

Only for this optional read, supply `BAY_BILLING_TOKEN` with personal Plan read permission via the environment. The [usage summary](https://docs.github.com/en/rest/billing/usage) alone cannot establish the remaining personal allowance or the spending block. The tool compares this month’s account-wide gross usage with the dashboard reading and uses the higher value. It reserves 60 minutes of standard Linux compute and 64 MiB of storage as a planning margin. Missing evidence, a review older than 15 minutes or outside the current UTC month, unavailable data, billable spend or insufficient headroom select local export. This is an estimate. Check the account again before pushing.

### Check the export and rehearse recovery

The [launcher](../../tools/ci/docker.sh) runs the complete suite and archive scan. It returns the tested bytes without a host mount. Only the four fixed release files and a local `release-manifest.json` enter `artifacts/emergency/RECEIPT/`. The record binds version, commit, Git tree, test counts, co-op revision, transcript digest and file hashes. The digest protects against replacement only when retained independently on a trusted machine. It is not a signature. Never upload the record or use a directory name as proof. A missing receipt or changed source requires a new full run.

The drill uses an in-memory GitHub substitute and temporary files. It simulates an upload with a lost response, resumes the draft, checks duplicate protection, damages the Worker copy and restores the saved distribution. To exercise a different previous release, run `npm run release:drill -- "$RECEIPT" "$PREVIOUS_DIR" "$PREVIOUS_VERSION" "$PREVIOUS_SUMS_SHA256"`. Supply the original four-file directory, its version without `v` and the independently recorded hash of `SHA256SUMS`. No production database or site changes. Check migration compatibility separately before any live rollback.

### Publish only with separate authorization

`npm run release:publish -- "$RECEIPT"` runs the offline drill by default. Live publication requires the exact private repository, its existing annotated tag object ID and the same commit on remote main. Fetch current refs and verify the tag, version and permissions first. Pushing main or a tag can trigger the ordinary workflow and use compute. Coordinate a single publisher and confirm the hosted release has stopped before using this path. If the tag is missing or a required check is blocked, retain the candidate and follow repository policy. These tools never create or move refs.

For an authorized operation only, use a dedicated repository-scoped `BAY_RELEASE_TOKEN` with Contents write permission. Set `REPO` to the exact owner/repository and `TAG_OBJECT` to the reviewed annotated tag object ID. The only command that writes a release on this private path is `npm run release:publish -- "$RECEIPT" --apply "$REPO" "$TAG_OBJECT"`. Use `npm run release:verify -- "$RECEIPT" --remote "$REPO" "$TAG_OBJECT"` for read-only reconciliation. Keep tokens out of Docker, source, shell arguments and logs.

If a response is lost, inspect the [release and drafts](https://docs.github.com/en/rest/releases/releases) first. Reuse the original receipt. A matching draft resumes missing uploads only. The tool downloads and compares the bytes before and after publication. An identical published release causes no writes. Foreign drafts, incomplete assets, duplicates and changed tags stop the operation. Never delete a tag or replace a published file to recover. If a process dies, remove only the empty `bay-publish.lock` directory under the common Git directory after confirming no publisher is active. The lock covers this checkout and its linked worktrees only.

## From commit to release

Review source, archives, assets and licenses in the [pre-publication review](OPEN_SOURCE.md). The Worker package built from this branch includes [standalone self-test instructions](WORKER.md), a check script and an in-memory database adapter. The packager compares every ZIP entry with its source file and runs the self-tests in separate temporary directories. Published attachments stay unchanged.

Before pushing a release tag, confirm **Enable release immutability** under **Settings → General → Releases** for this repository. Keep branch and tag protections active. Stop if you cannot confirm this setting. The workflow has no administrator token to check it ahead of time. [GitHub locks the tag and attachments at publication](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases). Include every file in the draft. Publish any software correction under a new version.

1. For the next release, run `npm version patch --no-git-tag-version` or choose the appropriate increment. Before final verification, update both READMEs, date the [changelog](../../CHANGELOG.md) entry and check version numbers and filenames in both languages. Follow the [translation workflow](../../CONTRIBUTING.md#maintain-bilingual-documentation) to refresh review records before running CI.
2. Follow the [protected branch workflow](DEVELOPMENT.md#public-maintenance) once public. Merge verified changes and run `git pull --ff-only` on clean main. Match `git log -1` to the commit verified by Actions or the local release receipt for your chosen route. Tags must exactly match the package version in `vMAJOR.MINOR.PATCH` format.
3. Read the release version from `package.json`. Use this number for tags and archives. Check tagger identity and check the remote with `git ls-remote --tags origin` to confirm the tag is unused. Push a new annotated tag only after separate release authorization. Recheck remote `main` and audit the tag before pushing. Keep the tip stable through publication. If it moves, stop and review again. Never move an existing tag.

```sh
set -eu
npm run check:identity
git fetch --no-tags origin refs/heads/main
test "$(git rev-parse HEAD)" = "$(git rev-parse FETCH_HEAD)"
tag=$(node -p '"v" + require("./package.json").version')
git tag -a "$tag" -m "$tag"
npm run check:history -- --all-refs
git push --no-follow-tags origin "refs/tags/$tag"
```

4. The read-only `verify` job repeats the full suite, including six-player network tests, host migration, co-op endings, bilingual LAN rooms and Worker recovery. Only new tags pass the four tested files to `release`. Intermediate artifacts expire after 1 day. Published downloads remain available.
5. Only `release` has `contents: write`. It uses a temporary token without checking out source or running project scripts. It checks the independently supplied manifest digest, the three package hashes, remote `main` and the annotated tag. It creates a draft tied to this run and checks the bot identity, draft ID and each attachment’s name, upload state, size and digest. It publishes by ID only when all four files match.
6. The read-only `verify-release` job checks the tag and GitHub’s signed release attestation. It downloads all four files, verifies each against the attestation and checks the manifest digest and package hashes. Also confirm anonymous downloads and open the game offline.

### Verify an immutable release

The original `v1.0.0` predates this protection and has no release attestation. Keep it intact. Use the checksums and an independent rebuild for that version.

For a later immutable release, download all four files into an empty directory. Set `tag` to the full tag including the leading `v`. In that directory, use a current [GitHub CLI](https://docs.github.com/en/code-security/how-tos/secure-your-supply-chain/secure-your-dependencies/verify-release-integrity) signed in to GitHub.

```sh
set -eu
: "${tag:?}"
version=${tag#v}
gh release verify "$tag" --repo AmoyDreamer/sunset-bay
for file in SunsetBay.html "sunset-bay-$version.zip" "sunset-bay-worker-$version.zip" SHA256SUMS; do
  gh release verify-asset "$tag" "$file" --repo AmoyDreamer/sunset-bay
done
```

The attestation binds the tag, commit and uploaded files. An independent rebuild checks whether the source produces those bytes. Compare the contents of GitHub’s generated source ZIP and tarball separately with the tagged Git tree.

### Recover an interrupted release

- After a timeout, check both published releases and drafts before retrying. If the original run left a matching draft, rerun its failed job to upload only missing files. Stop on conflicting records, changed refs or mismatched files. Never replace an upload or recreate the tag.
- A matching immutable release needs no writes. Publication may have succeeded even if verification failed. If the attestation is delayed beyond the built-in retries, rerun only `verify-release`. Investigate persistent failures before recommending the download.

Run `npm test -- tests/integration/release-workflow.test.ts` to rehearse publication, recovery and verification with local fixtures. The tests simulate GitHub responses. Confirm real permissions and signatures during the next authorized release.

## Online service and rollback

- Follow the [self-hosting guide](DEPLOYMENT.md) and verify same-origin rooms in isolation first. GitHub Releases leave sites unchanged.
- After deployment, run the [rollout check](DEPLOYMENT.md#verify-a-rollout). Record the version, digest and pass count. Keep a verified rollback copy and its configuration until both the check and a room test pass.
- Back up data and record the running version first. Use separate browsers to host, join, reconnect, finish a relay and leave. Verify host migration against the [multiplayer guide](ONLINE.md). Verify all players see the expected game version. Give credentials only to the hosting platform and keep them out of builds and source.
- On LAN, restore the page and server together. Online, verify database compatibility before restoring the last verified Worker and its site configuration. Run the rollout check for that build. If migrations are incompatible, suspend writes and test the fix or backup restore in isolation to protect new records.
- Package scans cover the current build. CI scans the history reachable from the checked-out commit. Before publishing, review other branches, tags, release attachments, workflow logs and third-party licenses separately.
