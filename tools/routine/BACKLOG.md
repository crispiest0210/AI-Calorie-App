# Routine backlog

Small, checked tasks for the scheduled routine. Each one is a single commit.
Take them from the top, and delete a task's line in the commit that finishes it.

Format: `- [ ] type: file: problem. Fix. Test: where.`

## Ready

- [ ] test: packages/db/src/sync/serialize.ts: the `goal_profile` branch is untested; a wrong field would corrupt synced goals. Test: serialize.test.ts.
- [ ] test: packages/db/src/sync/serialize.ts: recipes are untested (servings, cooked grams, ingredient order). Test: serialize.test.ts.
- [ ] test: packages/db/src/sync/transport.ts `push`: untested. It must POST the batch with its idempotency key and parse the reply. Test: transport.test.ts.
- [ ] test: apps/mobile/app/log.tsx: Scan, Photo, Quick add and New food must pass on the meal and the viewed date. Test: log-screen.test.tsx.
- [ ] test: apps/mobile/app/log.tsx: picking a meal category filters the list, and tapping it again clears the filter. Test: log-screen.test.tsx.
- [ ] test: apps/mobile/app/amount.tsx: changing unit converts the typed amount so the grams stay the same. Test: amount-screen.test.tsx.
- [ ] test: apps/api/src/routes/foods.ts: an upstream barcode hit is returned to the caller. Test: apps/api/test/api.test.ts ("barcode").
- [ ] test: packages/db/src/sync/engine.ts: lines 66-68 and 100-102 (the batch/outbox bookkeeping around a failed or partial push) are uncovered. Read them, then test them. Test: packages/db/test/ (sync engine test).
- [ ] test: packages/db/src/sync/apply.ts: branches 37-38, 59-60, 117 (conflict handling on pull) are uncovered; a wrong branch would drop remote edits. Test: packages/db/test/.
- [ ] test: packages/db/src/sync/transport.ts lines 101-106: `pull` and the push error path beyond the happy case. Check coverage, then test. Test: transport.test.ts.
- [ ] test: apps/api/src/routes/sync.ts: lines 66-68, 75-78 and 154-155 are uncovered. Read them, then add request-level tests. Test: apps/api/test/api.test.ts.
- [ ] test: apps/api/src/routes/foods.ts: lines 177-178 are uncovered. Read them, then test. Test: apps/api/test/api.test.ts.
- [ ] test: apps/api/src/routes/photos.ts: lines 128-129 are uncovered. Read them, then test. Test: apps/api/test/.
- [ ] test: apps/mobile/app/amount.tsx: lines 151 and 166 are uncovered. Read them, then test. Test: amount-screen.test.tsx.
- [ ] test: apps/mobile/app/goals.tsx: branches 88-89, 97, 100, 103, 110 are uncovered (validation messages). Test: goals-screen test.
- [ ] test: apps/mobile/src/components/EntryRow.tsx: lines 25, 28-29, 31 are uncovered. Read them, then test. Test: components tests.
- [ ] test: apps/mobile/src/components/DayView.tsx: lines 123 and 133 are uncovered. Read them, then test. Test: DayView tests.
- [ ] test: apps/mobile/app/(tabs)/history.tsx: line 135 is uncovered. Read it, then test. Test: history test.
- [ ] test: apps/mobile/app/entry/[id].tsx: lines 98-99 and 122 are uncovered. Read them, then test. Test: entry-screen test.
- [ ] test: apps/mobile/src/db/provider.tsx: lines 55-56 are uncovered (open failure). Read them, then test. Test: provider test.
- [ ] test: apps/mobile/src/sync/provider.tsx: lines 39-40 are uncovered. Read them, then test. Test: sync provider test.
- [ ] test: packages/db/src/repositories/foods.ts: lines 276-277 are uncovered. Read them, then test. Test: packages/db/test/repositories.test.ts.
- [ ] test: packages/db/src/repositories/entries.ts: branches 244-247 are uncovered. Read them, then test. Test: packages/db/test/repositories.test.ts.
- [ ] docs: README.md "Status": the AUD paragraph is one block of about 30 lines. Turn it into a table (finding, state, what is left) without changing any claim.

## Blocked

Do not attempt these. Each needs something a routine run does not have.

- AUD-009 (FDC nutrient priority): changes catalog values, so `catalog.sqlite` must be rebuilt from USDA data the sandbox cannot download. Tried and reverted on 2026-12-11, 2026-12-14 and 2026-12-22. Also needs decision D-5.
- AUD-013 catalog update path, AUD-025 estimate range over sync: too large for one commit, and they change the schema or the sync contract.
- AUD-030 build and release config: needs decision D-2.
- AUD-031 mL logging: needs decision D-8.
- AUD-036 Apple and Google sign-in: needs decision D-9.
