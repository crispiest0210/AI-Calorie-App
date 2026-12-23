#!/usr/bin/env bash
# Checks the working tree, then commits it. Arguments go to `git commit`:
#   commit.sh -m "fix: ..." -m "why"
set -uo pipefail
. "$(dirname "$0")/lib.sh"

[ $# -gt 0 ] || die "usage: commit.sh -m \"type: subject\" [-m \"why\"]"
files="$(git status --porcelain --untracked-files=all | cut -c4- | sed 's/.* -> //')"
[ -n "$files" ] || die "nothing to commit"
if grep -E '(^|/)\.env|^\.github/|catalog\.sqlite' <<<"$files"; then die "those files are off limits to the routine"; fi
if ! grep -qvE '^(tools/routine/BACKLOG\.md|docs/CODEBASE_AUDIT_AND_MVP_PLAN\.md)$' <<<"$files"; then
  die "status-only change. Put it in the commit that does the work."
fi

tools/routine/check.sh || exit 1
git add -A && git commit -q "$@" || die "git commit failed"
git log -1 --format='COMMITTED %h %s (%an <%ae>)'
git show --stat --format= HEAD | tail -1
