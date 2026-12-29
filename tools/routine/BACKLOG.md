# Routine backlog

Small, checked tasks for the scheduled routine. Each one is a single commit.
Take them from the top, and delete a task's line in the commit that finishes it.

Format: `- [ ] type: file: problem. Fix. Test: where.`

## Ready

- [ ] test: apps/api/src/vision/claude.ts: branch 129 is uncovered. Read it, then test. Test: apps/api/test/vision.test.ts.
- [ ] test(mobile): apps/mobile/app/quick-add.tsx: branches 44, 46 and 51 are uncovered. Read them, then test. Test: apps/mobile/__tests__.
- [ ] test(mobile): apps/mobile/app/goals.tsx: branches 97 and 100 are uncovered. Read them, then test. Test: apps/mobile/__tests__.
- [ ] test(mobile): apps/mobile/app/photo-review.tsx: branches 63 and 87 are uncovered. Read them, then test. Test: apps/mobile/__tests__.
- [ ] test(mobile): apps/mobile/app/custom-food.tsx: branch 69 is uncovered. Read it, then test. Test: apps/mobile/__tests__.
- [ ] test(mobile): apps/mobile/src/components/DayView.tsx: branches 48 and 63 are uncovered. Read them, then test. Test: apps/mobile/__tests__.
- [ ] test(mobile): apps/mobile/app/(tabs)/history.tsx: branches 46, 100, 172 and 190 are uncovered. Read them, then test. Test: apps/mobile/__tests__.
- [ ] test: apps/api/src/routes/sync.ts: branches 224, 239, 254, 271, 288, 304 and 323 are uncovered (null-row and nullable-column paths in readRow). Read them, then test or delete the line if unreachable. Test: apps/api/test/sync-pull.test.ts.
- [ ] test: apps/api/src/app.ts: branches 86, 93 and 220 are uncovered. Read them, then test or delete the line if unreachable. Test: apps/api/test/api.test.ts.
- [ ] test: apps/api/src/idempotency.ts: branch 33 (`rowCount ?? 0`) is uncovered. Read them, then test or delete the line if unreachable. Test: apps/api/test/idempotency.test.ts.
- [ ] test: packages/db/src/repositories/recipes.ts: branches 118 and 237 are uncovered. Read them, then test or delete the line if unreachable. Test: packages/db/test.
- [ ] test(mobile): apps/mobile/app/amount.tsx: branches 124, 179-180, 189 and 203 are uncovered. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test(mobile): apps/mobile/src/db/provider.tsx: lines 55-56 and branches 93, 97 are uncovered. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test(mobile): apps/mobile/app/log.tsx: lines 190 and 199 are uncovered. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test(mobile): apps/mobile/app/photo.tsx: branch 50 are uncovered. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test(mobile): apps/mobile/app/recipes.tsx: branch 26 are uncovered. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test(mobile): apps/mobile/app/scan.tsx: line 181 are uncovered. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test(mobile): apps/mobile/app/water.tsx: branch 95 are uncovered. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test(mobile): apps/mobile/app/(tabs)/settings.tsx: line 166 are uncovered. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test(mobile): apps/mobile/app/entry/[id].tsx: branch 85 are uncovered. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test(mobile): apps/mobile/app/recipe/[id].tsx: branch 199 are uncovered. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test(mobile): apps/mobile/src/auth/session.ts: branch 64 are uncovered. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.

## Blocked

Do not attempt these. Each needs something a routine run does not have.

- AUD-009 (FDC nutrient priority): changes catalog values, so `catalog.sqlite` must be rebuilt from USDA data the sandbox cannot download. Tried and reverted on 2026-12-11, 2026-12-14 and 2026-12-22. Also needs decision D-5.
- AUD-013 catalog update path, AUD-025 estimate range over sync: too large for one commit, and they change the schema or the sync contract.
- AUD-030 build and release config: needs decision D-2.
- AUD-031 mL logging: needs decision D-8.
- AUD-036 Apple and Google sign-in: needs decision D-9.
