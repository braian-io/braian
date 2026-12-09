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
pr_err="$(mktemp)"
trap 'rm -f "$saved" "$pr_err"' EXIT
pr_ok=0
if [ -n "$number" ] && [ "$number" != "null" ]; then
  gh pr edit "$number" --repo "$repo" --title "$title" --body-file "$report" 2>"$pr_err" && pr_ok=1
else
  gh pr create --repo "$repo" --base main --head "$branch" --title "$title" --body-file "$report" 2>"$pr_err" && pr_ok=1
fi
if [ "$pr_ok" -eq 1 ]; then
  exit 0
fi
if grep -q 'createPullRequest' "$pr_err" 2>/dev/null; then
  echo "branch ${branch} is pushed; GitHub Actions cannot open pull requests on this repository." >&2
  echo "Enable Settings → Actions → Allow GitHub Actions to create and approve pull requests," >&2
  echo "or set the E2E_WEIGHTS_GH_TOKEN repository secret to a PAT with pull-request scope." >&2
  cat "$pr_err" >&2
  exit 0
fi
cat "$pr_err" >&2
exit 1
