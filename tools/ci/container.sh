#!/usr/bin/env bash
# Internal Docker transport. Use docker.sh for manual verification.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
# Use only the active local Linux engine and its built-in builder.
context=$(docker context show)
endpoint=$(docker context inspect "$context" --format '{{.Endpoints.docker.Host}}')
if [[ $endpoint != unix://* || -n ${DOCKER_HOST:-} ]]; then
  echo 'Select a local Unix socket Docker context and unset DOCKER_HOST.' >&2
  exit 2
fi
engine=(docker --context "$context")
if ! "${engine[@]}" buildx inspect "$context" | grep -E '^Driver:[[:space:]]+docker$' >/dev/null; then
  echo 'Use the built-in Docker builder for this context.' >&2
  exit 2
fi

if [[ ${1:-} == --doctor ]]; then
  [[ $# == 1 ]] || exit 2
  platform=$("${engine[@]}" info --format '{{.OSType}}/{{.Architecture}}')
  [[ $platform == linux/* ]] || exit 1
  echo "Local Docker ready on $platform"
  exit 0
fi

mode=full
if [[ ${1:-} == --software ]]; then
  mode=software
  shift
elif [[ ${1:-} == --export ]]; then
  mode=export
  shift
  if (( $# != 1 )) || [[ $1 != "$(git rev-parse HEAD)" || -n $(git status --porcelain=v1) ]]; then
    echo 'Export requires a clean checkout at the exact commit.' >&2
    exit 2
  fi
fi
if (( $# > 1 )); then echo 'Expected [--software] [revision]' >&2; exit 2; fi
revision=$(git rev-parse --verify --end-of-options "${1:-HEAD}^{commit}")
git merge-base --is-ancestor "$revision" HEAD || { echo 'Expected HEAD or an ancestor.' >&2; exit 2; }
if [[ $(git rev-parse --is-shallow-repository) != false ]]; then
  echo 'Fetch the full branch history before running CI.' >&2
  exit 2
fi

# Keep local credentials, ignored files, other refs and host dependencies out of Docker.
# Check trust anchors on the host. The bundle contains no local Git settings.
pin=$(git config --local --get --default '' sunsetbay.root)
for expected in "$pin" "${BAY_HISTORY_ROOT:-}"; do
  if [[ -n $expected && $expected != "$(git --no-replace-objects rev-list --max-parents=0 "$revision")" ]]; then
    echo 'Unexpected history root.' >&2
    exit 2
  fi
done
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
if (( $# == 0 )); then
  if [[ -n $(git ls-files --others --exclude-standard) ]]; then
    echo 'Review untracked files. Mark new sources with git add -N or pass HEAD for the committed tree.' >&2
    exit 2
  fi
  git diff --no-ext-diff --no-textconv --binary --no-color HEAD -- > "$tmp/work.patch"
else
  : > "$tmp/work.patch"
fi
git bundle create "$tmp/history.bundle" HEAD
cp tools/ci/verify.sh "$tmp/verify.sh"

# An empty build context prevents the source or Git history entering image layers.
"${engine[@]}" build --builder "$context" --iidfile "$tmp/image" - < tools/ci/Dockerfile >&2
options=(--cpuset-cpus=0,1 --memory=8g --shm-size=2g)
if [[ ${DOCKER_DEFAULT_PLATFORM:-} == linux/amd64 && $("${engine[@]}" info --format '{{.Architecture}}') == aarch64 ]]; then
  # QEMU on ARM otherwise places some Go allocations outside the x64 runtime's address range.
  options+=(--ulimit stack=-1:-1)
fi
# Compare the resolved image config, not the buildx manifest (which can
# change just because of provenance). Pin the run to the inspected image.
if [[ $mode == full ]]; then
  identity=$("${engine[@]}" image inspect --format '{{json .RootFS.Layers}} {{json .Config}} {{.Os}}/{{.Architecture}} {{.Variant}}' "$(cat "$tmp/image")")
  host=$("${engine[@]}" info --format '{{.ID}} {{.OSType}}/{{.Architecture}} {{.ServerVersion}}')
  [[ $identity == '["sha256:'*'] {'*' linux/'* && -n $host ]] || exit 2
  runtime=$(printf '%s\n' "$identity" "$host" "${DOCKER_DEFAULT_PLATFORM:-native}" "${options[@]}" |
    node -e 'console.log(require("node:crypto").hash("sha256", require("node:fs").readFileSync(0)))')
  echo "CI runtime $runtime"
  if [[ $runtime == "${BAY_CI_REUSE:-}" ]]; then mode=refresh; fi
fi
echo "Local CI ($mode) at $revision" >&2
COPYFILE_DISABLE=1 tar --format=ustar -C "$tmp" -cf - history.bundle work.patch verify.sh |
  "${engine[@]}" run --rm --init -i --pull=never "${options[@]}" \
    "$(cat "$tmp/image")" bash -ec '
      tar -xf -
      if [[ $2 == export ]]; then
        set -o pipefail
        timeout --kill-after=10s 20m bash verify.sh "$@" 2>&1 | tee verification.log >&2
        cd repo
        exec node tools/release/candidate.ts emit "$1"
      fi
      exec timeout --kill-after=10s 20m bash verify.sh "$@"
    ' \
    verify "$revision" "$mode"
