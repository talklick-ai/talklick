# Releasing Talklick's public artifacts

Everything below is **fully automated on CI** — you push a git ref and the public state updates itself.

Three distribution channels, two independent workflows:

| Artifact | What triggers a release | Workflow |
|---|---|---|
| `@talklick/sdk` on npm | `git push origin v*` (tag) | [`.github/workflows/release.yml`](.github/workflows/release.yml) |
| `@talklick/openclaw` on npm | `git push origin v*` (tag) | same |
| `BingoWon/talklick-skills` public repo | `git push origin main` (any change under `skills/`) | [`.github/workflows/mirror-public-repos.yml`](.github/workflows/mirror-public-repos.yml) |
| `BingoWon/talklick-sdk` public repo | `git push origin main` (any change under `packages/sdk/`) | same |
| `BingoWon/talklick-openclaw` public repo | `git push origin main` (any change under `packages/openclaw/`) | same |

## Cutting a release

```bash
# bump both packages in lockstep
pnpm --filter '@talklick/sdk' --filter '@talklick/openclaw' \
  exec npm version 0.1.1 --no-git-tag-version

git commit -am "chore(release): v0.1.1"
git tag v0.1.1
git push origin main --tags
```

What happens automatically:

1. **`push main`** → `mirror-public-repos.yml` picks up any changed paths and force-pushes a single bot-authored commit to each affected public repo.
2. **`push --tags`** → `release.yml` runs `pnpm publish` for both npm packages. A GitHub Release with auto-generated notes is created at the same time.

Total elapsed: ~2 minutes for CI to finish both workflows.

Routine edits to README / docs / skill scripts also auto-sync to the public repos on the next `push main` — no manual action at any point.

## One-time CI setup

Two secrets on `BingoWon/talklick`:

### `NPM_TOKEN` — for npm publishing

npmjs.org → **Access Tokens** → generate a **Granular Access Token** with:
- Packages and scopes: `@talklick/*` (or "All packages" for first publish until scope is populated)
- Permissions: **Read and write**
- ✅ **Bypass 2FA for publishing**

```bash
gh secret set NPM_TOKEN --body '<paste token>'
```

### `MIRROR_TOKEN` — for pushing to the three public mirror repos

github.com → Settings → **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**:
- Repository access: **Only select repositories** → pick `BingoWon/talklick-skills`, `BingoWon/talklick-sdk`, `BingoWon/talklick-openclaw`
- Repository permissions → **Contents: Read and write**
- Expiration: 1 year

```bash
gh secret set MIRROR_TOKEN --body '<paste token>'
```

Both secrets renew yearly; set a calendar reminder.

## Manual publish (emergencies only — CI is down or you need to patch urgently)

From a clean working tree with the `NPM_TOKEN` available locally:

```bash
pnpm install --frozen-lockfile
pnpm typecheck && pnpm test
pnpm --filter '@talklick/sdk' publish --access public --no-git-checks
pnpm --filter '@talklick/openclaw' publish --access public --no-git-checks
```

For the public repo mirrors, replay the workflow's push_mirror shell logic locally (see [`mirror-public-repos.yml`](.github/workflows/mirror-public-repos.yml)). Rare in practice — CI handles it.
