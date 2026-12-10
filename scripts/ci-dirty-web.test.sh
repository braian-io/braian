#!/usr/bin/env bash
# Behaviour of scripts/ci-dirty-web.sh.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
guard="$root/scripts/ci-dirty-web.sh"
fail=0
dirs=()

cleanup() {
  local d
  for d in "${dirs[@]+"${dirs[@]}"}"; do
    rm -rf "$d"
  done
}
trap cleanup EXIT

new_repo() {
  local dir
  dir="$(mktemp -d)"
  dirs+=("$dir")
  (
    cd "$dir"
    git init -q
    git config user.email test@example.com
    git config user.name test
    mkdir -p apps/web/src
    printf 'export const routeTree = 1\n' > apps/web/src/routeTree.gen.ts
    git add apps/web/src/routeTree.gen.ts
    git commit -q -m init
  )
  printf '%s' "$dir"
}

run_guard() {
  local dir="$1"
  (cd "$dir" && bash "$guard")
}

expect_fail() {
  local name="$1"
  local dir="$2"
  set +e
  run_guard "$dir" >/dev/null 2>&1
  local code=$?
  set -e
  if [ "$code" -ne 0 ]; then
    printf 'ok  %s\n' "$name"
  else
    printf 'FAIL %s: guard passed\n' "$name" >&2
    fail=1
  fi
}

expect_pass() {
  local name="$1"
  local dir="$2"
  set +e
  run_guard "$dir" >/dev/null 2>&1
  local code=$?
  set -e
  if [ "$code" -eq 0 ]; then
    printf 'ok  %s\n' "$name"
  else
    printf 'FAIL %s: guard failed\n' "$name" >&2
    fail=1
  fi
}

dir="$(new_repo)"
expect_pass "clean tree" "$dir"

printf 'changed\n' >>"$dir/apps/web/src/routeTree.gen.ts"
expect_fail "modified routeTree.gen.ts" "$dir"

if [ "$fail" -ne 0 ]; then
  echo "ci-dirty-web: tests failed" >&2
  exit 1
fi
printf 'ci-dirty-web: all cases passed\n'