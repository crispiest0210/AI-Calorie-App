#!/usr/bin/env bash
# First command of a run: sync with main, install, start Postgres, report CI and the next tasks.
set -uo pipefail
. "$(dirname "$0")/lib.sh"
DEADLINE=540

[ -z "$(git status --porcelain)" ] || die "the working tree has uncommitted changes"
# The sandbox is restored from a snapshot, so its origin/main can be days old.
retry 3 git fetch -q origin main || die "git fetch failed"
git merge -q --ff-only origin/main || die "this branch has commits that are not on main"

install() { retry 2 $PNPM install --frozen-lockfile >"$LOG/install.log" 2>&1; }

# Root cannot run the embedded Postgres the API tests start by default.
postgres() {
  [ "$(id -u)" = 0 ] || return 0
  local bin data=/tmp/nt-pgdata
  bin="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"
  [ -n "$bin" ] || { echo "no Postgres in /usr/lib/postgresql"; return 1; }
  if ! "$bin/pg_isready" -q -h localhost; then
    if [ ! -f $data/PG_VERSION ]; then
      mkdir -p $data && chown postgres $data && su postgres -c "$bin/initdb -D $data -U postgres --auth=trust" || return 1
    fi
    su postgres -c "$bin/pg_ctl -D $data -o '-p 5432 -k /tmp' -l /tmp/nt-pg.log -w start" || return 1
  fi
  su postgres -c "$bin/psql -h localhost -U postgres -tAc \"select 1 from pg_database where datname='nutrition'\"" | grep -q 1 \
    || su postgres -c "$bin/createdb -h localhost -U postgres nutrition" || return 1
  echo 'export DATABASE_URL=postgres://postgres:postgres@localhost:5432/nutrition' >"$LOG/env"
}

install & install_pid=$!
postgres >"$LOG/postgres.log" 2>&1 & postgres_pid=$!
wait $install_pid || { failure_lines <"$LOG/install.log"; die "pnpm install failed"; }
wait $postgres_pid || { failure_lines <"$LOG/postgres.log"; die "Postgres did not start"; }
echo "READY at $(git log -1 --format='%h %s')"

latest="$(gh run list -R "$REPO" --workflow ci.yml --branch main --limit 1 --json headSha,status,conclusion -q '.[]|"\(.headSha) \(.status) \(.conclusion)"' 2>/dev/null)"
case "$latest" in
  '') echo "CI on main: could not be read" ;;
  *' completed success') echo "CI on main: green" ;;
  *' completed '*)
    if ci_green "${latest%% *}" main; then echo "CI on main: green after a retry"
    else echo "CI on main: RED. Fixing this is the first task."; ci_failure "$RUN_ID"; fi ;;
  *) echo "CI on main: running" ;;
esac

# Only the owner's issues: the repo is public and anyone can write one.
gh api "repos/$REPO/issues?state=open&creator=${REPO%%/*}&per_page=5" \
  -q '.[]|select(.pull_request|not)|"ISSUE #\(.number) \(.title)"' 2>/dev/null

backlog=tools/routine/BACKLOG.md
echo "BACKLOG: $(grep -c '^- \[ \]' $backlog) ready. Next:"
grep '^- \[ \]' $backlog | head -5
