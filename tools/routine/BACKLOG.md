# Routine backlog

Small, checked tasks for the scheduled routine. Each one is a single commit.
Take them from the top, and delete a task's line in the commit that finishes it.

Format: `- [ ] type: file: problem. Fix. Test: where.`

## Ready

- [ ] test: apps/mobile/app/amount.tsx: lines 151 and branches 124, 175, 177-180, 189, 203 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/mobile/app/log.tsx: lines 190, 199 and branches 53, 55, 69, 71, 115, 203, 208 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/mobile/app/provenance.tsx: branches 80-84, 163, 177 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: packages/db/src/repositories/recipes.ts: branches 76, 118, 223, 237, 248, 301 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/mobile/app/goals.tsx: branches 88-89, 97, 100, 103, 110 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/api/src/app.ts: branches 86, 93, 119, 220, 247 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/mobile/app/entry/[id].tsx: line 122 and branches 85, 114, 121, 139 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/mobile/src/db/provider.tsx: lines 55-56 and branches 43, 93, 97 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/mobile/app/photo-review.tsx: branches 63, 87, 223, 231 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/mobile/app/(tabs)/history.tsx: branches 46, 100, 172, 190 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/mobile/src/components/DayView.tsx: branches 48, 63, 87, 96 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: packages/db/src/repositories/entries.ts: branches 83, 245-246 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/api/src/routes/photos.ts: branches 51, 91, 316 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/mobile/app/(tabs)/settings.tsx: line 166 and branches 171, 176 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: packages/db/src/repositories/foods.ts: branches 300, 330 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: packages/db/src/sync/engine.ts: branches 58, 133 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: packages/db/src/sync/serialize.ts: branches 60, 128 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/api/src/retention.ts: branches 66, 79 are uncovered per gaps.sh. Read them (some may already be covered by older tests; delete the line if so), then test. Test: the file's existing test.
- [ ] test: apps/api/src/routes/sync.ts: branches at lines 102, 224, 230, 239, 254, 260, 271, 288 are uncovered. Read them, then test the rejected-input paths. Test: api sync route tests.
- [ ] docs: README.md "Status": the AUD paragraph is one block of about 30 lines. Turn it into a table (finding, state, what is left) without changing any claim.

## Blocked

Do not attempt these. Each needs something a routine run does not have.

- AUD-009 (FDC nutrient priority): changes catalog values, so `catalog.sqlite` must be rebuilt from USDA data the sandbox cannot download. Tried and reverted on 2026-12-11, 2026-12-14 and 2026-12-22. Also needs decision D-5.
- AUD-013 catalog update path, AUD-025 estimate range over sync: too large for one commit, and they change the schema or the sync contract.
- AUD-030 build and release config: needs decision D-2.
- AUD-031 mL logging: needs decision D-8.
- AUD-036 Apple and Google sign-in: needs decision D-9.
