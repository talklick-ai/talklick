#!/usr/bin/env bash
#
# Install `@talklick/openclaw` into the local OpenClaw extensions dir.
#
# The plugin lives in our pnpm monorepo at
# `packages/adapter-openclaw`, but OpenClaw's extension loader runs its
# own `npm install --omit=dev` inside the extension dir. npm doesn't
# understand pnpm's `workspace:*` protocol, so we can't just symlink;
# we have to produce a self-contained package with the workspace dep
# resolved to a `file:` reference.
#
# This script does exactly that in one step:
#   1. `rm -rf ~/.openclaw/extensions/talklick`
#   2. Copy the adapter-openclaw source (excluding node_modules) into
#      `~/.openclaw/extensions/talklick/`.
#   3. Rewrite package.json: `@talklick/adapter-shared: workspace:*` →
#      `file:<absolute path>`.
#   4. `npm install --omit=dev` in the copied dir.
#
# Re-run any time you change the adapter source — the pnpm workspace
# copy isn't kept in sync automatically (that's the tradeoff for
# avoiding pnpm's workspace-only resolution).
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
SRC=$ROOT/packages/adapter-openclaw
SHARED=$ROOT/packages/adapter-shared
DEST=$HOME/.openclaw/extensions/talklick

echo "[install] clearing $DEST"
rm -rf "$DEST"
mkdir -p "$DEST"

echo "[install] copying adapter-openclaw source (excluding node_modules, tests)"
# Copy everything except node_modules and test files.
(cd "$SRC" && find . -type f \
    ! -path './node_modules/*' \
    ! -path './.git/*' \
    ! -name '*.test.ts' \
    ! -name '*.live.test.ts' \
    ! -name '*.real.test.ts' \
    -print0 | while IFS= read -r -d '' f; do
      target="$DEST/${f#./}"
      mkdir -p "$(dirname "$target")"
      cp "$f" "$target"
    done)

echo "[install] rewriting package.json workspace dep → file: reference"
python3 - "$DEST/package.json" "$SHARED" <<'PY'
import json, sys
pkg_path, shared_abs = sys.argv[1], sys.argv[2]
pkg = json.load(open(pkg_path))
pkg['dependencies'] = pkg.get('dependencies', {})
pkg['dependencies']['@talklick/adapter-shared'] = f'file:{shared_abs}'
# Drop devDeps — npm --omit=dev skips them but leaving them out keeps
# the install log clean and makes the package JSON look intentional.
pkg.pop('devDependencies', None)
# Drop pnpm-only fields.
pkg.pop('pnpm', None)
json.dump(pkg, open(pkg_path, 'w'), indent=2)
PY

echo "[install] npm install (--omit=dev) inside $DEST"
(cd "$DEST" && npm install --omit=dev --no-audit --no-fund --silent 2>&1 | tail -3)

echo "[install] done. Verify with: openclaw plugins list | grep talklick"
