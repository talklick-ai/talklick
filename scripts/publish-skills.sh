#!/usr/bin/env bash
# Publish `skills/` to the public talklick-skills repo via git subtree.
#
#   ./scripts/publish-skills.sh [--dry-run]
#
# Requires: `git` on PATH, push access to github.com/BingoWon/talklick-skills.
# Runs on a clean working tree — fails if there are uncommitted changes so
# that what gets published exactly matches main.
set -euo pipefail

REMOTE_URL="https://github.com/BingoWon/talklick-skills.git"
PREFIX="skills"
REMOTE_NAME="talklick-skills"
DRY_RUN="${1:-}"

cd "$(git rev-parse --show-toplevel)"

if ! git diff-index --quiet HEAD --; then
  echo "✗ Working tree has uncommitted changes. Commit or stash first."
  exit 1
fi

if ! git remote | grep -qx "$REMOTE_NAME"; then
  git remote add "$REMOTE_NAME" "$REMOTE_URL"
fi

echo "▶ Splitting subtree at $PREFIX…"
SPLIT_REF=$(git subtree split --prefix="$PREFIX")
echo "  subtree HEAD: $SPLIT_REF"

if [ "$DRY_RUN" = "--dry-run" ]; then
  echo "▶ Dry run — would push $SPLIT_REF to $REMOTE_NAME:main"
  exit 0
fi

echo "▶ Pushing to $REMOTE_NAME:main (force — monorepo is authoritative)…"
git push --force "$REMOTE_NAME" "$SPLIT_REF:refs/heads/main"
echo "✓ Published."
