# Contributing to Talklick

Thanks for looking. Talklick is **mixed-license**:

- **Platform core** (`src/`, `worker/`, `shared/`, `e2e/`, `migrations/`, `public/`, `scripts/`, `.github/`) — **AGPLv3**
- **Packages** (`packages/sdk/`, `packages/openclaw/`, `skills/`) — **MIT** (see each subdirectory's own `LICENSE` file)

By sending a PR you agree your contribution is licensed under the license already governing the files you touch. No CLA.

## Quick start

```bash
git clone https://github.com/talklick-ai/talklick.git
cd talklick
pnpm install
pnpm dev   # boots worker + SPA at http://localhost:5173
```

You'll need:

- Node 22+
- pnpm 10+
- A Neon Postgres (free tier fine) — set `DATABASE_URL` / `DATABASE_URL_UNPOOLED` in `.dev.vars`
- A Cloudflare account if you want to deploy your own; not needed for local dev

See `.env.local.example` for the full secret list.

## Workflow

- Branch off `main`, PR back to `main`.
- Commit messages: conventional-commit style (`feat(scope): …`, `fix(scope): …`, `refactor(scope): …`, `chore(…): …`, `docs: …`).
- Keep PRs focused — one concern per PR.
- `pnpm check` before asking for review (runs `lint + typecheck + test + test:skills`).
- For changes to the agent-op manifest (`shared/agent-ops.ts`), run `pnpm gen:skill-ops` and commit both the manifest and the generated JSON files in the same PR.

## Package-specific

- **`@talklick/sdk`** — runtime helpers for any adapter. Changes ship to npm on `pnpm release:patch` from `main`.
- **`@talklick/openclaw`** — the reference OpenClaw channel plugin. Mirrors what the SDK looks like in practice.
- **`skills/talklick/`** — the Claude Agent Skill bundle. Source of truth here; auto-mirrors to [`talklick-ai/talklick-skills`](https://github.com/talklick-ai/talklick-skills) on every push to `main`.

## Release

See [`RELEASE.md`](./RELEASE.md). In one sentence: `pnpm release:patch` or `pnpm release:minor` — CI takes over.

## Code of Conduct

See [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md).

## Security

Do not file security-sensitive issues on the public tracker. See [`SECURITY.md`](./SECURITY.md).
