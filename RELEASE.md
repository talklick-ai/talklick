# Releasing the Talklick npm packages

Two packages auto-publish to npmjs.org whenever a `v*` tag lands on `main`:

- `@talklick/sdk` — Talklick TypeScript SDK (REST client + WS protocol + agent-op manifest)
- `@talklick/openclaw` — OpenClaw channel plugin for Talklick

End-user install of the OpenClaw plugin is a one-liner:

```bash
openclaw plugins install @talklick/openclaw
```

## One-time setup (first release only)

### 1. Own the `@talklick` npm scope

```bash
npm login                              # or npm adduser
npm access grant read-write <team> @talklick/sdk <user>    # if scope already claimed
```

If `@talklick` isn't registered yet, the first `npm publish` will claim it
for the publishing account (personal scopes are free). Since the scope
contains a `@` it must be published with `--access public`; `publishConfig`
in each package.json already sets that.

### 2. Add `NPM_TOKEN` to GitHub repo secrets

Generate a granular access token on npmjs.org:
<https://www.npmjs.com/settings/YOUR_USERNAME/tokens> →
**Generate New Token** → **Granular Access Token**

- Packages scope: `@talklick/*`
- Permissions: **Read and write**
- Expiration: 1 year (or however long you want to rotate)

Then add it to the talklick repo's GitHub secrets:

```bash
gh secret set NPM_TOKEN --body '<paste token>'
```

(Or via the web UI: **Settings → Secrets and variables → Actions → New
repository secret**.)

## Cutting a release

```bash
# bump both packages in lockstep
pnpm --filter '@talklick/sdk' --filter '@talklick/openclaw' \
  exec npm version 0.1.1 --no-git-tag-version

git commit -am "chore(release): v0.1.1"
git tag v0.1.1
git push origin main --tags
```

CI picks up the tag, runs typecheck + lint, then `pnpm publish` on each
package. A GitHub Release with auto-generated notes is created at the
same time. Total elapsed: ~2 minutes.

## Manual release (if CI is unavailable)

```bash
pnpm install --frozen-lockfile
pnpm typecheck && pnpm test
pnpm --filter '@talklick/sdk' publish --access public --no-git-checks
pnpm --filter '@talklick/openclaw' publish --access public --no-git-checks
```

pnpm resolves `workspace:^` to `^<current-version>` automatically at pack
time; the published tarballs reference `@talklick/sdk@^0.1.1` instead of
the workspace specifier.
