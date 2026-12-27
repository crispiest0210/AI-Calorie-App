# Routine backlog

Small, checked tasks for the scheduled routine. Each one is a single commit.
Take them from the top, and delete a task's line in the commit that finishes it.

Format: `- [ ] type: file: problem. Fix. Test: where.`

## Ready

- [ ] docs: README.md "Status": the AUD paragraph is one block of about 30 lines. Turn it into a table (finding, state, what is left) without changing any claim.
- [ ] test: apps/mobile/app/(tabs)/history.tsx: branches 46, 100, 172, 190 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/mobile/src/components/DayView.tsx: branches 48, 63, 87, 96 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/mobile/app/photo-review.tsx: branches 63, 87, 223 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/mobile/app/(tabs)/settings.tsx: line 166 and branch 176 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/mobile/app/entry/[id].tsx: branches 85, 121 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/mobile/src/components/EntryRow.tsx: branches 31, 61 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: packages/db/src/repositories/foods.ts: branch 300 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/mobile/app/amount.tsx: branches 124, 179-180, 189, 203 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/mobile/src/db/provider.tsx: lines 55-56 and branches 43, 93, 97 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: packages/db/src/repositories/recipes.ts: branches 76, 118, 237, 301 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/api/src/app.ts: branches 86, 93, 220 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/mobile/app/log.tsx: lines 190, 199 and branch 71 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/mobile/app/quick-add.tsx: branches 44, 46, 51 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/api/src/routes/photos.ts: branches 51, 91 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/mobile/app/goals.tsx: branches 97, 100 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: packages/db/src/repositories/entries.ts: branch 245 is uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: packages/db/src/repositories/outbox.ts: branch 22 is uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: packages/db/src/sync/apply.ts: branch 117 is uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: packages/db/src/sync/engine.ts: branch 133 is uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/api/src/db.ts: branch 54 (rollback failure inside withUser) is uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/api/src/idempotency.ts: branch 33 is uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/api/src/retention.ts: branch 79 is uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/api/src/routes/sync.ts: branches 224, 239, 254, 271 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.

## Blocked

Do not attempt these. Each needs something a routine run does not have.

- AUD-009 (FDC nutrient priority): changes catalog values, so `catalog.sqlite` must be rebuilt from USDA data the sandbox cannot download. Tried and reverted on 2026-12-11, 2026-12-14 and 2026-12-22. Also needs decision D-5.
- AUD-013 catalog update path, AUD-025 estimate range over sync: too large for one commit, and they change the schema or the sync contract.
- AUD-030 build and release config: needs decision D-2.
- AUD-031 mL logging: needs decision D-8.
- AUD-036 Apple and Google sign-in: needs decision D-9.
