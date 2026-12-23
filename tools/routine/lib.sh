# Shared by the routine scripts. Output is read by a model, so keep it short.
cd "$(git rev-parse --show-toplevel)" || exit 1
LOG="${TMPDIR:-/tmp}/nt-routine"
mkdir -p "$LOG"
PNPM="npx -y $(sed -n 's/.*"packageManager": *"\([^"]*\)".*/\1/p' package.json)"
REPO="$(git remote get-url origin | sed -E 's#(\.git)?/*$##; s#.*[/:]([^/]+/[^/]+)$#\1#')"
# shellcheck disable=SC1091
[ -f "$LOG/env" ] && . "$LOG/env"

die() { echo "STOP: $*"; exit 1; }

retry() { # retry <times> <command...>: for network calls
  local n=$1 i; shift
  for ((i = 1; i <= n; i++)); do "$@" && return 0; sleep $((i * 3)); done
  return 1
}

# Colour codes arrive raw from local logs and as a literal "^[" from gh.
plain() { sed -E $'s/(\x1b|\\^\\[)\\[[0-9;]*m//g; s/\r//g'; }

# The lines that explain a failure, not the whole log.
failure_lines() {
  local picked
  picked="$(plain | tee "$LOG/last-failure.txt" | grep -vE 'DeprecationWarning|ELIFECYCLE|Received [0-9]+ of|##\[group\]|::error|ERR_PNPM_RECURSIVE|pnpm recursive run|\[[0-9]+\] [A-Z]+: |^\s*$|✓|PASS ' \
    | grep -E 'error TS|FAIL|✗|×|●|→|[Ee]rror:|ERROR|ERR_|[Ee]xpected|Received|\.tsx?:[0-9]+|does not meet|differs|exit code' \
    | cut -c1-240 | awk '!seen[$0]++' | head -30)"
  if [ -n "$picked" ]; then echo "$picked"; else tail -15 "$LOG/last-failure.txt" | cut -c1-240; fi
}

ci_failure() { # ci_failure <run id>
  gh run view "$1" -R "$REPO" --json jobs -q '.jobs[]|.name as $j|.steps[]|select(.conclusion=="failure")|"failed step: "+$j+" / "+.name'
  gh run view "$1" -R "$REPO" --log-failed 2>/dev/null | cut -f3- | sed -E 's/^[0-9TZ:.-]+ //' | failure_lines
}

# wait_ci <sha> <branch>: 0 green, 1 red, 2 not finished before DEADLINE, 3 never started. Sets RUN_ID.
wait_ci() {
  local began=$SECONDS row status conclusion
  RUN_ID=
  while [ "$SECONDS" -lt "$DEADLINE" ]; do
    row="$(gh run list -R "$REPO" --workflow ci.yml --branch "$2" --commit "$1" --limit 1 \
      --json databaseId,status,conclusion -q '.[]|"\(.databaseId) \(.status) \(.conclusion)"' 2>/dev/null)"
    read -r RUN_ID status conclusion <<<"$row"
    if [ "$status" = completed ]; then [ "$conclusion" = success ] && return 0; return 1; fi
    [ -z "$RUN_ID" ] && [ $((SECONDS - began)) -gt 120 ] && return 3
    sleep 8
  done
  return 2
}

# A red run gets one retry of its failed jobs, so a slow runner is not mistaken for a bug.
ci_green() { # ci_green <sha> <branch>
  local rc attempt
  wait_ci "$1" "$2"; rc=$?
  [ $rc -eq 1 ] || return $rc
  attempt="$(gh api "repos/$REPO/actions/runs/$RUN_ID" -q .run_attempt 2>/dev/null)"
  [ "$attempt" = 1 ] || return 1
  gh run rerun "$RUN_ID" -R "$REPO" --failed >/dev/null 2>&1 || return 1
  sleep 10
  wait_ci "$1" "$2"
}
