#!/usr/bin/env bash
# Runs what CI would run for the files changed since main, in parallel. Prints failures only.
#   check.sh          affected packages
#   check.sh --all    everything
set -uo pipefail
. "$(dirname "$0")/lib.sh"
export CI=1

changed="$( { git diff --name-only origin/main; git ls-files --others --exclude-standard; } | sort -u)"
[ "${1:-}" = --all ] && changed=package.json
jobs=
add() { for j in "$@"; do case " $jobs " in *" $j "*) ;; *) jobs="$jobs $j" ;; esac; done; }
while IFS= read -r file; do
  case "$file" in
    '' | *.md | docs/* | tools/routine/*) ;;
    packages/core/*) add types lint core db api mobile fdc photo ;;
    packages/db/*) add types lint db api mobile fdc ;;
    packages/tokens/* | apps/mobile/*) add types lint mobile ;;
    apps/api/*) add types lint api ;;
    tools/fdc-import/*) add types lint fdc ;;
    tools/photo-eval/*) add types lint photo ;;
    *) add types lint core db api mobile fdc photo ;;
  esac
done <<<"$changed"
[ -n "$jobs" ] || { echo "CHECKS: nothing to test (docs only)"; exit 0; }

run() {
  case $1 in
    types) $PNPM -r run typecheck ;;
    lint) $PNPM lint ;;
    core) $PNPM --filter @nt/core run test:coverage ;; # CI fails under 100%
    db) $PNPM --filter @nt/db run test ;;
    api) $PNPM --filter @nt/api run test ;;
    mobile) $PNPM --filter @nt/mobile run test ;;
    fdc) $PNPM --filter @nt/fdc-import run test ;;
    photo) $PNPM --filter @nt/photo-eval run test ;;
  esac
}

pids=
for job in $jobs; do
  run "$job" >"$LOG/$job.log" 2>&1 &
  pids="$pids $job:$!"
done
failed=
for entry in $pids; do wait "${entry#*:}" || failed="$failed ${entry%%:*}"; done

if [ -n "$failed" ]; then
  for job in $failed; do echo "--- $job FAILED (full log: $LOG/$job.log)"; failure_lines <"$LOG/$job.log"; done
  exit 1
fi
echo "CHECKS PASS:$jobs (${SECONDS}s)"
if grep -qE '^(tools/fdc-import/src/|packages/core/src/(normalize|nutrients|energy|fdc-adapters)\.ts)' <<<"$changed"; then
  echo "NOTE: this may change the bundled catalog. The sandbox cannot rebuild it, so CI fails if any catalog value moves."
fi
