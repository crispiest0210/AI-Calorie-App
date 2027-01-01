# Routine backlog

Small, checked tasks for the scheduled routine. Each one is a single commit.
Take them from the top, and delete a task's line in the commit that finishes it.

Format: `- [ ] type: file: problem. Fix. Test: where.`

## Ready

- [ ] test: apps/mobile/app/scan.tsx: re-check line 181 neighbours for error paths are uncovered. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test: apps/mobile/src/components/DayView.tsx: branches 48 and 63 uncovered in the coverage report. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test: apps/mobile/app/photo.tsx: branch 50 uncovered in the coverage report. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test: apps/mobile/app/water.tsx: branch 95 uncovered in the coverage report. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test: apps/mobile/app/entry/[id].tsx: branch 85 uncovered in the coverage report. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test: apps/mobile/src/components/EntryRow.tsx: branch 61 uncovered in the coverage report. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test: apps/mobile/src/components/FoodRow.tsx: branch 26 uncovered in the coverage report. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test: apps/api/src/routes/sync.ts: branches 224,239,254,271,288,304 (readRow returns null for a missing row in each table) uncovered in the coverage report. Read them, then test or delete the line if unreachable. Test: apps/api/test.
- [ ] test: apps/mobile/app/quick-add.tsx: branches 44,46,51 (the hint text for half-typed, zero energy, and missing energy) uncovered in the coverage report. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test: apps/mobile/app/amount.tsx: branches 124,179-180,189,203 uncovered in the coverage report. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test: apps/mobile/app/(tabs)/history.tsx: branches 46,193 uncovered in the coverage report. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test: apps/api/src/server.ts: branches 44,47,56-57 (PORT and photo-analysis warning) uncovered in the coverage report. Read them, then test or delete the line if unreachable. Test: apps/api/test.
- [ ] test: apps/api/src/app.ts: branch 86 uncovered in the coverage report. Read them, then test or delete the line if unreachable. Test: apps/api/test.
- [ ] test: apps/api/src/db.ts: branch 54 uncovered in the coverage report. Read them, then test or delete the line if unreachable. Test: apps/api/test.
- [ ] test: apps/api/src/idempotency.ts: branch 33 uncovered in the coverage report. Read them, then test or delete the line if unreachable. Test: apps/api/test.
- [ ] test: apps/api/src/routes/photos.ts: branch 91 uncovered in the coverage report. Read them, then test or delete the line if unreachable. Test: apps/api/test.
- [ ] test: apps/mobile/app/custom-food.tsx: branch 69 uncovered in the coverage report. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test: apps/mobile/app/goals.tsx: branch 97 uncovered in the coverage report. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test: apps/mobile/app/photo-review.tsx: branch 63 uncovered in the coverage report. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test: apps/mobile/app/recipes.tsx: branch 26 uncovered in the coverage report. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test: apps/mobile/src/components/Button.tsx: branch 40 uncovered in the coverage report. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test: apps/mobile/src/components/MacroBars.tsx: branch 26 uncovered in the coverage report. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test: apps/mobile/src/components/NumberField.tsx: branch 53 uncovered in the coverage report. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.
- [ ] test: apps/mobile/src/components/TrendChart.tsx: branch 38 uncovered in the coverage report. Read them, then test or delete the line if unreachable. Test: apps/mobile/__tests__.

## Blocked

Do not attempt these. Each needs something a routine run does not have.

- AUD-009 (FDC nutrient priority): changes catalog values, so `catalog.sqlite` must be rebuilt from USDA data the sandbox cannot download. Tried and reverted on 2026-12-11, 2026-12-14 and 2026-12-22. Also needs decision D-5.
- AUD-013 catalog update path, AUD-025 estimate range over sync: too large for one commit, and they change the schema or the sync contract.
- AUD-030 build and release config: needs decision D-2.
- AUD-031 mL logging: needs decision D-8.
- AUD-036 Apple and Google sign-in: needs decision D-9.
