#!/usr/bin/env bash
# Runs full CI on a temporary branch and moves main only when it is green, so
# main never holds a commit CI has not passed. Safe to run again.
set -uo pipefail
. "$(dirname "$0")/lib.sh"
DEADLINE=570 # under the 10-minute limit of one tool call

[ -z "$(git status --porcelain)" ] || die "commit or discard your changes first"
# One scratch branch is reused, because the sandbox may not delete branches. It
# only ever holds copies, so it is overwritten when a dropped commit left it
# diverged. Nothing else is ever force-pushed.
stage() {
  branch=claude/ship-next
  git push -q --force origin "HEAD:refs/heads/$branch" 2>"$LOG/push.log" && return 0
  branch="claude/ship-${sha:0:12}"
  git push -q origin "HEAD:refs/heads/$branch" 2>"$LOG/push.log"
}
cleanup() { [ "$branch" = claude/ship-next ] || git push -q origin --delete "$branch" >/dev/null 2>&1; }

while :; do
  retry 3 git fetch -q origin main || die "git fetch failed"
  if ! git merge-base --is-ancestor origin/main HEAD; then
    git rebase -q origin/main >"$LOG/rebase.log" 2>&1 || { git rebase --abort; die "conflicts with new commits on main"; }
  fi
  count="$(git rev-list --count origin/main..HEAD)"
  [ "$count" -gt 0 ] || { echo "nothing to ship"; exit 0; }

  sha="$(git rev-parse HEAD)"
  retry 3 stage || { failure_lines <"$LOG/push.log"; die "push failed"; }
  ci_green "$sha" "$branch"
  case $? in
    1) echo "CI RED on $branch. main is untouched."; ci_failure "$RUN_ID"; cleanup; exit 1 ;;
    2) echo "CI is still running. Run ship.sh again."; exit 2 ;;
    3) cleanup; die "CI did not start for $branch" ;;
  esac

  # Rejected only if someone pushed meanwhile: then rebase and test the result.
  if git push -q origin HEAD:main 2>"$LOG/push.log"; then
    cleanup
    echo "SHIPPED $count to main, CI green:"
    git log --format='%h %s' -"$count"
    exit 0
  fi
  cleanup
  retry 3 git fetch -q origin main
  git merge-base --is-ancestor origin/main HEAD && { failure_lines <"$LOG/push.log"; die "main refused the push"; }
done
