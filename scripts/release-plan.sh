#!/usr/bin/env bash
# Decides what a release run has to do. Usage: TAG=v1.2.0 scripts/release-plan.sh
# Prints commit, archived and previous as name=value lines.
set -euo pipefail

fail() { echo "::error::$1" >&2; exit 1; }

[[ "$TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "Use a version like v1.2.0, not '$TAG'."

# Every release that already has a saved copy of its site
saved=$(gh api "repos/$GITHUB_REPOSITORY/releases?per_page=100" \
  --jq '.[] | select(any(.assets[]; .name == "site.tar.gz")) | .tag_name')

if commit=$(git rev-parse -q --verify "refs/tags/$TAG^{commit}"); then
  git merge-base --is-ancestor "$commit" origin/main || fail "$TAG is not on main. Merge it first."
else
  commit=$(git rev-parse origin/main)
fi

archived=false
if grep -qxF "$TAG" <<< "$saved"; then
  archived=true
else
  newest=$(printf '%s\n%s\n' "$saved" "$TAG" | sort -V | tail -1)
  [[ "$newest" == "$TAG" ]] || fail "$TAG is older than $newest. Choose a higher version."
fi

# The release marked "Latest" is the one that is online
previous=$(gh release list --json tagName,isLatest --jq '.[] | select(.isLatest) | .tagName')
if [[ "$previous" == "$TAG" ]]; then previous=; fi

echo "commit=$commit"
echo "archived=$archived"
echo "previous=$previous"
