#!/usr/bin/env bash
# Run from a fresh checkout with full history. Only the dist ref is pushed.
set -euo pipefail

source_commit=$(git rev-parse HEAD)
main_commit=$(git ls-remote --exit-code origin refs/heads/main | cut -f1)
if [[ "$source_commit" != "$main_commit" ]]; then
  echo 'A newer main commit exists. Skipping this run.'
  exit 0
fi

message="Publish $source_commit"
if git show-ref --verify --quiet refs/remotes/origin/dist; then
  if [[ $(git log -1 --format=%s origin/dist) == "$message" ]]; then
    echo 'This commit was already published.'
    exit 0
  fi
  git worktree add --detach dist origin/dist
  previous=$(git rev-list --count --first-parent origin/dist)
else
  git worktree add --orphan -b dist dist
  previous=0
fi

# One distribution commit per version. A failed push does not consume a number.
version="1.0.$((previous + 1))"
script=dist/edh-multi-deck.user.js
meta=dist/edh-multi-deck.meta.js
sed -E "s|^// @version +.*$|// @version      $version|" src/edh-multi-deck.js > "$script"
sed -n '1,/^\/\/ ==\/UserScript==$/p' "$script" > "$meta"

node --check "$script"
grep -Fxq "// @version      $version" "$meta"
grep -Fxq '// ==/UserScript==' "$meta"
git -C dist add edh-multi-deck.user.js edh-multi-deck.meta.js
git -C dist -c user.name='github-actions[bot]' \
  -c user.email='41898282+github-actions[bot]@users.noreply.github.com' commit -m "$message"
git push origin "$(git -C dist rev-parse HEAD):refs/heads/dist"
echo "Published v$version from $source_commit"
