#!/usr/bin/env bash
# Clones external reference repositories into .references/repos/
# Safe to re-run: if a directory already exists, we pull instead of clone.

set -euo pipefail

cd "$(dirname "$0")/.."
REPO_ROOT="$PWD"
REFS_DIR="$REPO_ROOT/.references/repos"

mkdir -p "$REFS_DIR"
cd "$REFS_DIR"

# Format: clone_or_pull <target_dir> <git_url> [--depth 1]
clone_or_pull() {
  local target="$1"
  local url="$2"
  local extra_args="${3:-}"

  if [ -d "$target/.git" ]; then
    echo "→ Updating $target"
    (cd "$target" && git pull --ff-only || echo "  ⚠️  pull failed, skipping")
  else
    echo "→ Cloning $target ← $url"
    # shellcheck disable=SC2086
    git clone $extra_args "$url" "$target"
  fi
}

echo "=== Cloning reference repositories into $REFS_DIR ==="
echo

# Core stack references
clone_or_pull electric              https://github.com/electric-sql/electric.git
clone_or_pull clerk-javascript      https://github.com/clerk/javascript.git
clone_or_pull shadcn-ui             https://github.com/shadcn-ui/ui.git
clone_or_pull drizzle-orm           https://github.com/drizzle-team/drizzle-orm.git
clone_or_pull hono                  https://github.com/honojs/hono.git
clone_or_pull radix-primitives      https://github.com/radix-ui/primitives.git
# TanStack ecosystem (shallow — all reference-only)
clone_or_pull tanstack-query        https://github.com/TanStack/query.git    "--depth 1"
clone_or_pull tanstack-router       https://github.com/TanStack/router.git   "--depth 1"
clone_or_pull tanstack-table        https://github.com/TanStack/table.git    "--depth 1"
clone_or_pull tanstack-form         https://github.com/TanStack/form.git     "--depth 1"
clone_or_pull tanstack-virtual      https://github.com/TanStack/virtual.git  "--depth 1"
clone_or_pull tanstack-db           https://github.com/TanStack/db.git       "--depth 1"

# Cloudflare
clone_or_pull cloudflare-templates  https://github.com/cloudflare/templates.git
clone_or_pull workers-sdk           https://github.com/cloudflare/workers-sdk.git

# Next.js examples (shallow to save space)
clone_or_pull next-js               https://github.com/vercel/next.js.git "--depth 1"

# MCP + A2A
clone_or_pull mcp-typescript-sdk    https://github.com/modelcontextprotocol/typescript-sdk.git
clone_or_pull a2a-protocol          https://github.com/a2aproject/A2A.git

# Testing
clone_or_pull playwright            https://github.com/microsoft/playwright.git "--depth 1"

# Ecosystem for potential integration (shallow)
clone_or_pull openclaw              https://github.com/openclaw/openclaw.git "--depth 1"

echo
echo "=== Done. Total size: ==="
du -sh "$REFS_DIR"
