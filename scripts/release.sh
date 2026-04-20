#!/usr/bin/env bash
# Bump both npm packages in lockstep, commit, tag, push.
# CI picks up the tag and auto-publishes to npm + creates a GitHub Release.
#
# Usage:
#   pnpm release:patch       # 0.1.0 → 0.1.1   (bug fixes)
#   pnpm release:minor       # 0.1.0 → 0.2.0   (new features, still 0.x)
#
# Major bumps (any v1.0.0+) are intentionally NOT supported by this
# script, and the release CI workflow has a guard that rejects major-
# version tags. To deliberately cut v1.0.0, update both this script AND
# the major-bump guard in `.github/workflows/release.yml` in the same
# PR — that extra friction is the whole point.
set -euo pipefail

BUMP="${1:-}"
if [ "$BUMP" != "patch" ] && [ "$BUMP" != "minor" ]; then
  echo "Usage: $0 {patch|minor}"
  echo "  patch — bug fixes only"
  echo "  minor — new features, still 0.x"
  echo "  (major bumps are not supported by this script; see release.yml guard)"
  exit 2
fi

cd "$(git rev-parse --show-toplevel)"

if ! git diff-index --quiet HEAD --; then
  echo "✗ Working tree has uncommitted changes. Commit or stash first."
  exit 1
fi

CURRENT_BRANCH=$(git symbolic-ref --short HEAD)
if [ "$CURRENT_BRANCH" != "main" ]; then
  echo "✗ Not on main (current: $CURRENT_BRANCH). Release from main only."
  exit 1
fi

# Bump both packages in lockstep so their versions stay matched.
pnpm --filter '@talklick/sdk' --filter '@talklick/openclaw' \
  exec npm version "$BUMP" --no-git-tag-version >/dev/null

NEW_VERSION=$(node -p "require('./packages/sdk/package.json').version")

# Paranoia: if we somehow ended up at a major-version bump, refuse.
# (Shouldn't ever happen with npm version patch|minor, but cheap check.)
MAJOR="${NEW_VERSION%%.*}"
if [ "$MAJOR" != "0" ]; then
  echo "✗ Refusing: bumped to v$NEW_VERSION which crosses into a major version."
  git checkout -- packages/sdk/package.json packages/openclaw/package.json
  exit 1
fi

git add packages/sdk/package.json packages/openclaw/package.json
git commit -m "chore(release): v$NEW_VERSION"
git tag "v$NEW_VERSION"

echo "▶ pushing main + v$NEW_VERSION tag…"
git push origin main
git push origin "v$NEW_VERSION"

echo
echo "✓ Tagged v$NEW_VERSION and pushed."
echo "  CI (release.yml) will publish @talklick/sdk@$NEW_VERSION + @talklick/openclaw@$NEW_VERSION"
echo "  and create a GitHub Release within ~2 minutes."
echo "  Watch: https://github.com/talklick-ai/talklick/actions"
