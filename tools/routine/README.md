# Scheduled routine

A cloud scheduled task runs several times a day and lands a few small commits
on `main`. These scripts do the mechanical work, so a run spends its tokens on
code instead of setup, polling and logs.

| Script | What it does |
|---|---|
| `start.sh` | Syncs with `main`, installs, starts Postgres, reports CI and the next tasks |
| `check.sh` | Runs CI's checks for the changed packages in parallel, printing failures only |
| `commit.sh` | Runs `check.sh`, then commits; refuses status-only commits and off-limits files |
| `ship.sh` | Runs full CI on the scratch branch `claude/ship-next` and moves `main` only when it is green |
| `gaps.sh` | Lists untested code, for refilling the backlog |

`BACKLOG.md` is the queue. Add a line under Ready to have the routine do
something, or under Blocked to stop it trying.
