#!/usr/bin/env bash
# Push all public-mirror subtrees in one shot: skills, sdk, openclaw.
# Run after `git push origin main` when you want the public repos to
# reflect the latest state — routine, idempotent, force-push.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

bash scripts/publish-skills.sh
bash scripts/publish-sdk.sh
bash scripts/publish-openclaw.sh

echo
echo "✓ All public mirrors updated."
