#!/usr/bin/env bash
# After `pnpm --dir apps/web build`, fail if the build rewrote tracked files.
# TanStack Router writes apps/web/src/routeTree.gen.ts during vite build; it must
# match the committed copy or autodeploy leaves a dirty tree and the next
# detached checkout fails.
#
# Usage (from repo root, after the web client build):
#   bash scripts/ci-dirty-web.sh
set -euo pipefail

root="$(git rev-parse --show-toplevel)"
cd "$root"

dirty="$(git status --porcelain --untracked-files=no)"
if [ -z "$dirty" ]; then
  echo "ci-dirty-web: working tree clean after web build"
  exit 0
fi

echo "ci-dirty-web: the web build changed tracked files. Regenerate and commit them." >&2
echo "  Example: pnpm --dir apps/web build && git add apps/web/src/routeTree.gen.ts" >&2
echo >&2
printf '%s\n' "$dirty" >&2
exit 1