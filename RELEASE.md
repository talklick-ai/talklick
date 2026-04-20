# Releasing Talklick's public artifacts

Everything below is **fully automated on CI** — you push a git ref and the public state updates itself.

Three distribution channels, two independent workflows:

| Artifact | What triggers a release | Workflow |
|---|---|---|
| `@talklick/sdk` on npm | `git push origin v*` (tag) | [`.github/workflows/release.yml`](.github/workflows/release.yml) |
| `@talklick/openclaw` on npm | `git push origin v*` (tag) | same |
| `talklick-ai/talklick-skills` public repo | `git push origin main` (any change under `skills/`) | [`.github/workflows/mirror-public-repos.yml`](.github/workflows/mirror-public-repos.yml) |
| `talklick-ai/talklick-sdk` public repo | `git push origin main` (any change under `packages/sdk/`) | same |
| `talklick-ai/talklick-openclaw` public repo | `git push origin main` (any change under `packages/openclaw/`) | same |

## Cutting a release

One command. Pick the bump type:

```bash
pnpm release:patch       # 0.1.0 → 0.1.1   (bug fix)
pnpm release:minor       # 0.1.0 → 0.2.0   (new features, still 0.x)
```

The script:
1. Verifies clean working tree + on `main`.
2. Bumps both `@talklick/sdk` and `@talklick/openclaw` to the same new version.
3. Commits `chore(release): v<new>`.
4. Tags `v<new>`.
5. Pushes `main` + the tag to origin.

CI then takes over (~2 minutes end-to-end):

1. **`push v*` tag** → `release.yml` refuses any non-`0.x` version, runs `pnpm publish` for both packages, and creates a GitHub Release with auto-generated notes.
2. **`push main`** → `mirror-public-repos.yml` force-pushes a single bot-authored commit to each affected public repo (tree-hash guard skips repos whose subtree didn't change).

### Major version bumps are intentionally blocked

`scripts/release.sh` accepts only `patch` and `minor` — `npm version minor` on `0.9.x` bumps to `0.10.0`, never `1.0.0`. Even if someone bypasses the script and force-pushes a `v1.0.0` tag, the first step of `release.yml` is a guard that rejects any non-zero major version.

When the project is genuinely ready to cut `v1.0.0`, update **both** the `scripts/release.sh` allow-list AND the major-bump guard in `release.yml` in the same PR — the dual-change requirement makes accidental 1.0 releases impossible.

### Routine edits

README, docs, skill scripts — edit, commit to `main`, push. The mirror workflow auto-syncs any affected public repo. No version bump needed for docs-only changes; no manual action at any point.

## One-time CI setup

Two secrets on `talklick-ai/talklick`:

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
- Repository access: **Only select repositories** → pick `talklick-ai/talklick-skills`, `talklick-ai/talklick-sdk`, `talklick-ai/talklick-openclaw`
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
