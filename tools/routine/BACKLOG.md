# Routine backlog

Small, checked tasks for the scheduled routine. Each one is a single commit.
Take them from the top, and delete a task's line in the commit that finishes it.

Format: `- [ ] type: file: problem. Fix. Test: where.`

## Ready

- [ ] test: apps/api/src/db.ts: the rollback `.catch(() => undefined)` (line 54) is uncovered. Make `rollback` itself fail and check the original error is the one thrown. Test: apps/api/test/db.test.ts.
- [ ] test: apps/api/src/retention.ts: the default `SWEEP_INTERVAL_MS` (line 79) is never used by a test. Use fake timers and a stub pool, advance 15 minutes and check a second sweep ran. Test: apps/api/test/retention.test.ts.
- [ ] test: apps/api/src/routes/matching.ts: the `seen.size >= 25` early break (line 28) is uncovered. Insert 30 catalog foods that match one label and check at most 25 candidates are considered. Test: apps/api/test/matching.test.ts.
- [ ] test: apps/api/src/routes/photos.ts: branches 51 and 91 are uncovered. Read them, then test or delete the line if unreachable. Test: apps/api/test/photos.test.ts.
- [ ] test: apps/api/src/vision/claude.ts: branch 129 is uncovered. Read it, then test. Test: apps/api/test/vision.test.ts.
- [ ] test: apps/api/src/app.ts: branches 86, 93 and 220 are uncovered. Read them, then test. Test: apps/api/test/api.test.ts.
- [ ] test: apps/api/src/rate-limit.ts: branch 19 (`describeWindow` for a window that is not 60s) is uncovered. Test the 429 message for a 10-second window. Test: apps/api/test/rate-limit-windows.test.ts.
- [ ] test: apps/api/src/storage.ts: branch 48 (`options.fetch ?? fetch`) uses the global fetch in no test. Stub globalThis.fetch and check the store calls it. Test: apps/api/test/storage.test.ts.
- [ ] test: packages/db/src/repositories/outbox.ts: `pendingCount` fallback `?? 0` (line 22) is uncovered. Probably unreachable; check, then delete the line or test.
- [ ] test: packages/db/src/repositories/recipes.ts: branches 118, 237 and 301 are uncovered. Read them, then test. Test: packages/db/test/recipes.test.ts.
- [ ] test(mobile): apps/mobile/app/quick-add.tsx: branches 44, 46 and 51 are uncovered. Read them, then test. Test: apps/mobile/__tests__.
- [ ] test(mobile): apps/mobile/app/goals.tsx: branches 97 and 100 are uncovered. Read them, then test. Test: apps/mobile/__tests__.
- [ ] test(mobile): apps/mobile/app/photo-review.tsx: branches 63 and 87 are uncovered. Read them, then test. Test: apps/mobile/__tests__.
- [ ] test(mobile): apps/mobile/app/custom-food.tsx: branch 69 is uncovered. Read it, then test. Test: apps/mobile/__tests__.
- [ ] test(mobile): apps/mobile/src/components/DayView.tsx: branches 48 and 63 are uncovered. Read them, then test. Test: apps/mobile/__tests__.
- [ ] test(mobile): apps/mobile/app/(tabs)/history.tsx: branches 46, 100, 172 and 190 are uncovered. Read them, then test. Test: apps/mobile/__tests__.

## Blocked

Do not attempt these. Each needs something a routine run does not have.

- AUD-009 (FDC nutrient priority): changes catalog values, so `catalog.sqlite` must be rebuilt from USDA data the sandbox cannot download. Tried and reverted on 2026-12-11, 2026-12-14 and 2026-12-22. Also needs decision D-5.
- AUD-013 catalog update path, AUD-025 estimate range over sync: too large for one commit, and they change the schema or the sync contract.
- AUD-030 build and release config: needs decision D-2.
- AUD-031 mL logging: needs decision D-8.
- AUD-036 Apple and Google sign-in: needs decision D-9.
