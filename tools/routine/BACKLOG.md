# Routine backlog

Small, checked tasks for the scheduled routine. Each one is a single commit.
Take them from the top, and delete a task's line in the commit that finishes it.

Format: `- [ ] type: file: problem. Fix. Test: where.`

## Ready

- [ ] fix: apps/api/src/db.ts `createPool`: the pool has no `error` listener, so Postgres dropping an idle connection crashes the server. Log the message only. Test: apps/api/test/db.test.ts.
- [ ] fix: apps/api/src/server.ts: the sweeper only starts when photo storage is configured, so without it expired idempotency keys are never purged. Purge them on the same interval either way. Test: apps/api/test/retention.test.ts.
- [ ] fix: apps/mobile/app/scan.tsx `lookup`: the fetch has no timeout, so a stalled connection leaves "Looking it up…" showing and blocks further scans. Abort after 15 s; the existing catch already shows the right copy. Test: scan-screen.test.tsx.
- [ ] fix: apps/mobile/app/scan.tsx `lookup`: a 429 says "Check your connection". Say there were too many lookups and to wait a minute. Test: scan-screen.test.tsx.
- [ ] fix: apps/mobile/app/(tabs)/settings.tsx: Export and Delete can be tapped again while `busy`, which starts a second request. Disable both while `busy !== null`. Test: settings-screen.test.tsx.
- [ ] fix: packages/db/src/sync/transport.ts `call`: the timeout is cleared once headers arrive, so a stalled body hangs sync forever. Keep it armed until the body is read. Test: transport.test.ts.
- [ ] fix: apps/mobile/app/entry/[id].tsx: a blank, zero or half-typed amount hides Save without a reason. Show the same kind of hint quick-add does. Test: entry-detail-screen.test.tsx.
- [ ] fix: apps/api/src/routes/foods.ts `lookupBarcode`: a barcode miss is cached forever, so a product added upstream later is never found. Ignore misses whose `looked_up` is over 30 days old. Test: apps/api/test/api.test.ts ("barcode").
- [ ] fix: apps/api/src/routes/foods.ts `lookupBarcode`: caching a catalog hit over an old miss leaves `not_found` true, so the next scan still misses. Reset it in the upsert. Test: apps/api/test/api.test.ts ("barcode").
- [ ] fix: apps/api/src/vision/claude.ts: a dropped connection is an `APIError` with no status, so the message reads "returned undefined". Handle `APIConnectionError` separately. Test: vision.test.ts.
- [ ] fix: apps/mobile/app/photo-review.tsx `confirm`: `mealSlot` from the route is cast, not checked, so a bad value is stored. Validate against `MEAL_SLOTS` as amount.tsx does. Test: photo-review-screen.test.tsx.
- [ ] fix: apps/api/src/server.ts: an unparseable `MIN_APP_VERSION` silently turns the version gate off. Refuse to start instead, as `authConfigFromEnv` does for a short secret. Put the check in a function that can be tested. Test: app-version.test.ts.
- [ ] fix: apps/api/src/server.ts: shutdown ends the pool while requests are still in flight, and a second signal calls `pool.end()` twice, which rejects. End the pool in the `server.close` callback, once. Extract the handler so it can be tested.
- [ ] fix: apps/mobile/app/entry/[id].tsx `saveAmount`: if the food is gone or the unit does not resolve, Save does nothing. Say why. Test: entry-detail-screen.test.tsx.
- [ ] fix: apps/mobile/app/custom-food.tsx: the save error stays on screen after the user edits the field it complained about. Clear it on any change. Test: custom-food-screen.test.tsx.
- [ ] fix: apps/mobile/app/custom-food.tsx: Save is disabled with no reason when the name or energy is missing but other fields are filled. Extend `hint`. Test: custom-food-screen.test.tsx.
- [ ] fix: apps/mobile/app/quick-add.tsx: typing only a macro leaves Add disabled with no reason. Say energy is needed. Test: quick-add.test.tsx.
- [ ] fix: apps/mobile/app/(tabs)/settings.tsx: "Last synced" shows only a time, so yesterday's sync looks like today's. Include the day when it is not today. Test: settings-screen.test.tsx.
- [ ] fix: apps/mobile/app/(tabs)/settings.tsx `exportData`: no timeout, so a stalled connection leaves "Preparing…" forever. Abort after 60 s; the catch already explains. Test: settings-screen.test.tsx.
- [ ] fix: apps/mobile/app/(tabs)/settings.tsx `deleteAccount`: no timeout, so a stalled connection leaves "Deleting…" forever. Abort after 30 s and say the account may or may not be deleted. Test: settings-screen.test.tsx.
- [ ] fix: packages/db/src/sync/transport.ts `call`: a 200 with a malformed body throws a raw SyntaxError or ZodError whose text reaches the user. Throw `SyncError('server', …)`. Test: transport.test.ts.
- [ ] fix: apps/mobile/app/sign-in.tsx: errors are not announced to screen readers. Add `accessibilityRole="alert"` as quick-add does. Test: sign-in-screen.test.tsx.
- [ ] fix: apps/mobile/app/custom-food.tsx: the save error is not announced to screen readers, though the hint is. Same fix. Test: custom-food-screen.test.tsx.
- [ ] fix: apps/mobile/app/amount.tsx: the "cannot be resolved" reason is not announced to screen readers. Same fix. Test: amount-screen.test.tsx.
- [ ] fix: apps/mobile/app/recipe/[id].tsx: the ingredient Remove control is bare text, smaller than the 44 pt target. Use the Pressable pattern from water.tsx. Test: recipe-screen.test.tsx.
- [ ] fix: apps/mobile/app/recipe/[id].tsx: a servings value of 0 or blank stays on screen but is silently not saved. Say it must be above zero. Test: recipe-screen.test.tsx.
- [ ] fix: apps/mobile/app/recipes.tsx: the recipe name is bare text acting as a button, smaller than 44 pt. Make the whole card pressable. Test: recipes-screen.test.tsx.
- [ ] fix: apps/mobile/app/water.tsx: adding a custom amount gives no haptic, unlike every other logging action. Call `successFeedback()`. Test: water-screen.test.tsx.
- [ ] fix: apps/mobile/app/sign-in.tsx: Resend code gives no sign that it worked. Confirm a new code was sent. Test: sign-in-screen.test.tsx.
- [ ] test: packages/db/src/sync/serialize.ts: the `goal_profile` branch is untested; a wrong field would corrupt synced goals. Test: serialize.test.ts.
- [ ] test: packages/db/src/sync/serialize.ts: recipes are untested (servings, cooked grams, ingredient order). Test: serialize.test.ts.
- [ ] test: packages/db/src/sync/transport.ts `push`: untested. It must POST the batch with its idempotency key and parse the reply. Test: transport.test.ts.
- [ ] test: apps/mobile/app/log.tsx: Scan, Photo, Quick add and New food must pass on the meal and the viewed date. Test: log-screen.test.tsx.
- [ ] test: apps/mobile/app/log.tsx: picking a meal category filters the list, and tapping it again clears the filter. Test: log-screen.test.tsx.
- [ ] test: apps/mobile/app/amount.tsx: changing unit converts the typed amount so the grams stay the same. Test: amount-screen.test.tsx.
- [ ] test: apps/api/src/routes/foods.ts: an upstream barcode hit is returned to the caller. Test: apps/api/test/api.test.ts ("barcode").
- [ ] docs: README.md "Status": the AUD paragraph is one block of about 30 lines. Turn it into a table (finding, state, what is left) without changing any claim.

## Blocked

Do not attempt these. Each needs something a routine run does not have.

- AUD-009 (FDC nutrient priority): changes catalog values, so `catalog.sqlite` must be rebuilt from USDA data the sandbox cannot download. Tried and reverted on 2026-12-11, 2026-12-14 and 2026-12-22. Also needs decision D-5.
- AUD-013 catalog update path, AUD-025 estimate range over sync: too large for one commit, and they change the schema or the sync contract.
- AUD-030 build and release config: needs decision D-2.
- AUD-031 mL logging: needs decision D-8.
- AUD-036 Apple and Google sign-in: needs decision D-9.
