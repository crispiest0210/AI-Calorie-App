# Routine backlog

Small, checked tasks for the scheduled routine. Each one is a single commit.
Take them from the top, and delete a task's line in the commit that finishes it.

Format: `- [ ] type: file: problem. Fix. Test: where.`

## Ready

- [ ] test: apps/mobile/src/components/EntryRow.tsx: lines 25, 28-29, 31 are uncovered. Read them, then test. Test: components tests.
- [ ] test: apps/mobile/app/(tabs)/history.tsx: line 135 is uncovered. Read it, then test. Test: history test.
- [ ] test: apps/mobile/app/entry/[id].tsx: lines 98-99 and 122 are uncovered. Read them, then test. Test: entry-screen test.
- [ ] test: apps/mobile/src/db/provider.tsx: lines 55-56 are uncovered (open failure). Read them, then test. Test: provider test.
- [ ] test: apps/mobile/src/sync/provider.tsx: lines 39-40 are uncovered. Read them, then test. Test: sync provider test.
- [ ] test: apps/api/src/routes/sync.ts: branches at lines 102, 224, 230, 239, 254, 260, 271, 288 are uncovered. Read them, then test the rejected-input paths. Test: api sync route tests.
- [ ] test: apps/api/src/app.ts: line 227 and branches 62, 86, 93, 119, 180, 205 are uncovered. Read them, then test. Test: api app tests.
- [ ] test: apps/mobile/app/amount.tsx: lines 151 and 166 and branches 124, 175-180, 189, 203 are uncovered. Read them, then test. Test: amount screen test.
- [ ] test: apps/mobile/app/provenance.tsx: branches 80-84, 98-100, 163, 177 are uncovered. Read them, then test. Test: provenance-screen test.
- [ ] test: apps/mobile/app/log.tsx: lines 190, 199 and branches 53, 55, 69, 71, 115 are uncovered. Read them, then test. Test: log-screen test.
- [ ] test: apps/api/src/routes/photos.ts: lines 128-129 and branches 51, 91, 106, 127 are uncovered. Read them, then test. Test: api photos tests.
- [ ] test: apps/mobile/app/photo-review.tsx: branches 63, 87, 142, 155, 172 are uncovered. Read them, then test. Test: photo-review-screen test.
- [ ] test: packages/db/src/repositories/recipes.ts: branches 76, 118, 223, 237, 248, 301 are uncovered. Read them, then test. Test: recipes repository tests.
- [ ] test: apps/mobile/app/goals.tsx: branches 88-89, 97, 100, 103, 110 are uncovered. Read them, then test. Test: goals-screen test.
- [ ] test: packages/db/src/repositories/entries.ts: branches 83, 124, 210, 245-246 are uncovered. Read them, then test. Test: entries repository tests.
- [ ] test: packages/db/src/sync/engine.ts: line 102 and branches 58, 98, 101, 133 are uncovered. Read them, then test. Test: sync engine tests.
- [ ] test: packages/db/src/sync/serialize.ts: branches 34-35, 60, 128 are uncovered. Read them, then test. Test: serialize tests.
- [ ] test: apps/mobile/app/_layout.tsx: lines 23, 34-35, 59 are uncovered. Read them, then test. Test: layout test.
- [ ] test: apps/api/src/vision/claude.ts: branches 45, 96, 129 are uncovered. Read them, then test. Test: vision tests.
- [ ] test: apps/mobile/app/quick-add.tsx: branches 44, 46, 51 are uncovered. Read them, then test. Test: quick-add test.
- [ ] test: packages/db/src/sync/transport.ts: branches 54, 56 are uncovered. Read them, then test. Test: transport tests.
- [ ] docs: README.md "Status": the AUD paragraph is one block of about 30 lines. Turn it into a table (finding, state, what is left) without changing any claim.

## Blocked

Do not attempt these. Each needs something a routine run does not have.

- AUD-009 (FDC nutrient priority): changes catalog values, so `catalog.sqlite` must be rebuilt from USDA data the sandbox cannot download. Tried and reverted on 2026-12-11, 2026-12-14 and 2026-12-22. Also needs decision D-5.
- AUD-013 catalog update path, AUD-025 estimate range over sync: too large for one commit, and they change the schema or the sync contract.
- AUD-030 build and release config: needs decision D-2.
- AUD-031 mL logging: needs decision D-8.
- AUD-036 Apple and Google sign-in: needs decision D-9.
