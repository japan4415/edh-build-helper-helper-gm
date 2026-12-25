#!/usr/bin/env bash
# Exercise the real publishing script against a disposable local Git remote.
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

git init -q -b main "$tmp/source"
cp -R scripts src "$tmp/source/"
cd "$tmp/source"
git config user.name 'Test'
git config user.email 'test@example.invalid'
git add scripts src
git commit -qm 'First version'
first=$(git rev-parse HEAD)
git init -q --bare -b main "$tmp/remote.git"
git remote add origin "$tmp/remote.git"
git push -q origin main

publish() {
  git clone -q "$tmp/remote.git" "$tmp/$1"
  (
    cd "$tmp/$1"
    git switch -q --detach "$2"
    bash scripts/publish.sh
  )
}

check_release() {
  local expected=$1
  git --git-dir="$tmp/remote.git" show dist:edh-multi-deck.user.js > "$tmp/script.js"
  git --git-dir="$tmp/remote.git" show dist:edh-multi-deck.meta.js > "$tmp/meta.js"
  node --check "$tmp/script.js"
  [[ $(head -1 "$tmp/meta.js") == '// ==UserScript==' ]]
  [[ $(grep -c '^// @version ' "$tmp/meta.js") == 1 ]]
  grep -Fxq '// @name         EDH Build Helper - マイデッキ切り替え' "$tmp/meta.js"
  grep -Fxq '// @namespace    https://umetyaduke-edh-build-helper.hf.space/userscripts/multi-deck' "$tmp/meta.js"
  grep -Fxq "// @version      $expected" "$tmp/meta.js"
  grep -Fxq '// @downloadURL  https://raw.githubusercontent.com/japan4415/edh-build-helper-helper-gm/dist/edh-multi-deck.user.js' "$tmp/meta.js"
  grep -Fxq '// @updateURL    https://raw.githubusercontent.com/japan4415/edh-build-helper-helper-gm/dist/edh-multi-deck.meta.js' "$tmp/meta.js"
  [[ $(tail -1 "$tmp/meta.js") == '// ==/UserScript==' ]]
  head -n "$(wc -l < "$tmp/meta.js" | tr -d ' ')" "$tmp/script.js" | cmp - "$tmp/meta.js"
  [[ $(git --git-dir="$tmp/remote.git" rev-parse main) == "$(git rev-parse HEAD)" ]]
}

publish first "$first"
check_release 1.0.1

echo '// second build' >> src/edh-multi-deck.js
git commit -qam 'Second version'
git push -q origin main
second=$(git rev-parse HEAD)
publish second "$second"
check_release 1.0.2
grep -Fxq '// second build' "$tmp/script.js"

publish retry "$second"
publish stale "$first"
check_release 1.0.2

# Invalid source must never displace the working version on dist.
echo 'const invalid = ;' >> src/edh-multi-deck.js
git commit -qam 'Broken version'
git push -q origin main
if publish invalid "$(git rev-parse HEAD)" > "$tmp/invalid.log" 2>&1; then
  echo 'Published invalid source' >&2
  exit 1
fi
grep -q 'SyntaxError' "$tmp/invalid.log"
check_release 1.0.2
[[ $(git --git-dir="$tmp/remote.git" rev-list --count dist) == 2 ]]
echo 'Initial publish, update, retry, stale run and invalid source checks passed.'
