#!/usr/bin/env bash
# Runs as the Ubuntu user inside a disposable container.
set -euo pipefail
git clone --quiet --no-checkout history.bundle repo
cd repo
git checkout --quiet --detach "$1"
if [[ -s ../work.patch ]]; then
  git apply --index --whitespace=nowarn ../work.patch
  echo 'Including tracked working changes.'
fi
printf 'Testing %s on %s, Node %s, npm %s\n' "$(git write-tree)" "$(uname -m)" "$(node -v)" "$(npm -v)"
node tools/checks/check-history.ts
node tools/checks/check-source.ts
node tools/checks/check-deployment.ts --source
mkdir ../source
git checkout-index --all --prefix="$PWD/../source/"
scan=(gitleaks --ignore-gitleaks-allow --redact=100 --no-banner)
"${scan[@]}" git . --log-opts="HEAD --full-history -m"
"${scan[@]}" dir ../source
npm ci --ignore-scripts --no-audit
npm audit --audit-level=moderate

# The host has authenticated a full run for this exact tree. History and
# advisory data can change without changing the tree, so always check both.
if [[ $2 == refresh ]]; then
  echo "Fresh checks passed for $(git rev-parse --verify HEAD)"
  exit 0
fi

if [[ $2 == software ]]; then
  npm run cloud
  npm run test:software
  echo 'Only the six-client software check ran.'
  exit 0
fi
npm run check:docs
npm run verify:full
"${scan[@]}" dir artifacts/release --max-archive-depth 3
printf 'Tested commit %s\n' "$(git rev-parse --verify HEAD)"
echo 'Local verification complete.'
