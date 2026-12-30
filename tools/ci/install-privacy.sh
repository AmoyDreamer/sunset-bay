#!/usr/bin/env bash
# Explicit per-clone install. No global Git settings and no dependency install hooks.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../.." && pwd)
if (( $# > 1 )) || [[ $# == 1 && $1 != --check ]]; then exit 2; fi
if git config --get core.hooksPath >/dev/null; then
  echo 'Custom hooks path detected. Keep existing hooks and review integration manually.' >&2
  exit 1
fi
hooks=$(git rev-parse --git-common-dir)/hooks
[[ ! -L "$hooks" ]] || exit 1
if [[ ${1:-} == --check ]]; then [[ -d "$hooks" ]] || exit 1; fi
mkdir -p "$hooks"
stage=$(mktemp -d "$hooks/.privacy.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT

# Snapshot the reviewed files so checkout of an untrusted PR cannot change the hooks.
target="$hooks/bay-privacy"
for hook in commit-msg pre-push; do
  cat > "$stage/$hook" <<'HOOK'
#!/bin/sh
check="$(dirname "$0")/bay-privacy/tools/checks/check-history.ts"
case "$(basename "$0")" in
  commit-msg) exec node "$check" --commit-msg "$1" ;;
  pre-push) exec node "$check" --pre-push ;;
  *) exit 1 ;;
esac
HOOK
  if [[ ${1:-} == --check ]]; then [[ -f "$hooks/$hook" && -x "$hooks/$hook" ]] || exit 1; fi
  if [[ -L "$hooks/$hook" || ( -e "$hooks/$hook" && ! -f "$hooks/$hook" ) ]] ||
    { [[ -f "$hooks/$hook" ]] && ! cmp -s "$hooks/$hook" "$stage/$hook"; }; then
    echo 'Existing Git hook detected. No hooks were changed.' >&2
    exit 1
  fi
done
for dir in "$target" "$target/tools" "$target/tools/checks" "$target/assets"; do
  [[ ! -L "$dir" ]] || exit 1
  if [[ ${1:-} == --check ]]; then [[ -d "$dir" ]] || exit 1; fi
  mkdir -p "$dir"
done
printf '%s\n' '{"type":"module"}' > "$stage/package.json"
if [[ ${1:-} == --check ]]; then
  [[ -f "$target/package.json" && ! -L "$target/package.json" ]] || exit 1
  cmp -s "$stage/package.json" "$target/package.json"
  for file in tools/checks/check-{history,source,deployment}.ts assets/inventory.json; do
    [[ -f "$target/$file" && ! -L "$target/$file" ]] && cmp -s "$root/$file" "$target/$file" || exit 1
  done
  exit 0
fi
for file in tools/checks/check-{history,source,deployment}.ts assets/inventory.json; do
  cp "$root/$file" "$stage/$(basename "$file")"
  mv -f "$stage/$(basename "$file")" "$target/$file"
done
mv -f "$stage/package.json" "$target/package.json"
for hook in commit-msg pre-push; do
  chmod 700 "$stage/$hook"
  mv -f "$stage/$hook" "$hooks/$hook"
done
echo 'Installed local commit-msg and pre-push privacy checks.'
