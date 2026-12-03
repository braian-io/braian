#!/usr/bin/env bash
# Publish scripts/e2e-weights.json on chore/e2e-shard-weights and open or
# update the pull request against main. The push refspec is that branch.
# This script refuses to push main.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

branch="chore/e2e-shard-weights"
repo="${BRAIAN_E2E_CALIBRATE_REPO:-braian-io/braian}"
report="${REPORT:-${1:-}}"

if [ "$branch" = "main" ] || [ "$branch" = "master" ]; then
  echo "refusing to publish weights on ${branch}" >&2
  exit 1
fi
if [ -z "$report" ] || [ ! -f "$report" ]; then
  echo "missing weights report" >&2
  exit 1
fi

saved="$(mktemp)"
cp scripts/e2e-weights.json "$saved"
trap 'rm -f "$saved"' EXIT

git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"

git checkout -- scripts/e2e-weights.json
git fetch --no-tags origin main
if git ls-remote --exit-code --heads origin "$branch" >/dev/null; then
  git fetch --no-tags origin "$branch"
  git checkout -B "$branch" "origin/$branch"
  if ! git merge --no-edit origin/main; then
    git merge --abort
    echo "merge of main into ${branch} conflicted; refusing to force-push" >&2
    exit 1
  fi
else
  git checkout -B "$branch" origin/main
fi

cp "$saved" scripts/e2e-weights.json
if ! git diff --quiet -- scripts/e2e-weights.json; then
  git add -- scripts/e2e-weights.json
  git commit -m "Calibrate e2e shard weights from recent main runs"
  git push origin "HEAD:${branch}"
else
  echo "weights already match ${branch}"
fi

title="Calibrate e2e shard weights"
number="$(gh pr list --repo "$repo" --base main --head "$branch" --state open --json number --jq '.[0].number')"
if [ -n "$number" ] && [ "$number" != "null" ]; then
  gh pr edit "$number" --repo "$repo" --title "$title" --body-file "$report"
else
  gh pr create --repo "$repo" --base main --head "$branch" --title "$title" --body-file "$report"
fi
