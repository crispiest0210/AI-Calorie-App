# Nutrition Tracker

A local-first calorie and macro tracker. Every nutrient number on screen traces
to a named database record; nothing is estimated or inferred.

Built from the [Product & Architecture Spec](https://claude.ai/artifact/27veyRAvDFfsyEg52tw4b9).
This repository implements **Phases 0–4**: the foundations, the offline MVP,
accounts and sync, recipes, trends and the performance pass, and the photo
analysis beta. Phase 5 (production hardening) is next. See
[Status & next steps](#status--next-steps) for what is still open before an
MVP release.

---

## What works today

Log food and water, set goals, and see the day add up — with no account, no
network and no telemetry.

| Requirement | State |
| --- | --- |
| F1 Goals: energy, macros (g or % of energy), fiber min, sodium max, water — dated and versioned | Done |
| F2 Search foods; Recent, Frequent and My foods tabs | Done (local FTS5) |
| F3 Log a food by serving, in grams, or in mL | Done — opens on the source's serving |
| F4 Meal slots; copy a meal from yesterday | Done |
| F5 Today: totals, remaining, per-meal breakdown | Done |
| F6 Water quick-adds and custom amounts | Done |
| F7 Custom food from a nutrition label | Done |
| F8 Offline logging and search | Done — logging and search never touch the network; only sync, barcode lookup and photo analysis do |
| F12 History | Done — a 30-day list |
| Quick add (calories without a food) | Done |
| F9 Barcode scan → branded food | Done |
| F10 Account and multi-device sync | Done |
| F14 Export and account deletion | Done |
| F11 Recipes: ingredients, yield, per-serving nutrition | Done |
| F12 7 and 30-day trends against the goals of each day | Done |
| F13 Photo analysis | Done (beta) — photo → draft → review → log, with scheduled image deletion |

An account is optional. Everything works without one; signing in adds sync,
barcode lookup and photo analysis, and nothing else. Anything logged before signing in is already
in the outbox, so the first sync adopts it — that is the local-to-account
upgrade, with no separate migration step.

## Layout

```
packages/core        nutrition engine: nutrient codes, decimal math, unit
                     conversion, totals, goals, normalization, formatting
packages/db          SQLite schema (checked-in SQL), Drizzle mirror,
                     repositories, the day reader, the client sync engine
apps/api             Hono API on Postgres: sync, catalog, barcode, export,
                     photo analysis, the image store and the retention sweeper
packages/tokens      design tokens (light/dark, spacing, type, motion)
apps/mobile          Expo Router app (iOS + Android from one codebase)
tools/fdc-import     builds the bundled offline catalog from USDA/OFF data
tools/photo-eval     scores photo analysis: match accuracy, gram error,
                     unmatched rate, and "no nutrient field from the model"
fixtures/            committed USDA + Open Food Facts records: the golden test
                     set and the seed catalog's source
```

## Running it

```bash
pnpm install
pnpm --filter @nt/mobile start
```

The bundled catalog is committed, so this works on a fresh clone. To rebuild it
from source:

```bash
pnpm catalog:fetch    # ~17 MB of pinned USDA releases into data/fdc
pnpm catalog:build    # → apps/mobile/assets/catalog.sqlite
```

Then press `i` or `a` in the Expo CLI. The first launch copies the bundled
catalog into place; everything after that is local reads and writes.

Note that `catalog:build` overwrites the committed
`apps/mobile/assets/catalog.sqlite`; only run it when you mean to change the
shipped catalog. `pnpm catalog:seed` builds a 583-food catalog from the committed fixtures into
the OS temp directory (`fixture-catalog.sqlite`) without touching it; pass
`--out=<path>` to choose another location. It also writes
`catalog-quarantine.json` next to the output.

Requirements: Node >= 22 and pnpm 12 (`packageManager` pins pnpm 12.5.1).

```bash
pnpm -r run typecheck
pnpm -r run test            # engine, database, importer, UI, API
pnpm --filter @nt/core test:coverage   # 100% lines/branches/functions — the Phase 0 gate
pnpm lint
```

All four were run on 2026-12-15 (Linux, pnpm 12.5.1, `CI=1`) and
pass: 1,241 tests (core 300, db 197, mobile 508 in 63 suites, api 191,
fdc-import 21, photo-eval 24), lint clean, coverage 100%. The Metro bundle
step from CI (`pnpm --filter @nt/mobile exec expo export --platform ios
--output-dir /tmp/export`), `catalog:fetch`/`catalog:build` and starting the
app were not re-run.

The API tests need a real Postgres, because row-level security is what they
check and nothing in memory enforces it. They start an embedded server on their
own; set `DATABASE_URL` to use one you already have, which is what CI does.

### Running with an account

Accounts are off until the app knows where to talk to. Fill in `expo.extra` in
`apps/mobile/app.json`:

```json
{ "apiBaseUrl": "https://…", "supabaseUrl": "https://….supabase.co", "supabaseAnonKey": "…" }
```

With those blank the app runs in local mode, which is a supported state rather
than a degraded one.

### Running the API

`apps/api/src/server.ts` wires the app, the image store, the vision model and
the retention sweeper from the environment:

```bash
DATABASE_URL=postgres://…            # connects as the non-owner API role
SUPABASE_JWT_SECRET=…                # verifies access tokens
SUPABASE_URL=https://….supabase.co   # photo storage — both of these or neither
SUPABASE_SERVICE_ROLE_KEY=…
PHOTO_BUCKET=meal-photos             # optional; a private bucket
ANTHROPIC_API_KEY=…                  # the vision model; absent disables analysis
PHOTO_MODEL=…                        # optional model override
pnpm --filter @nt/api dev            # listens on :8787 (PORT to change)
```

Apply `apps/api/migrations` first (`migrate()` in `apps/api/src/migrate.ts`
runs them in order, as the tests do). Without the storage or model variables
the photo routes answer `upstream_unavailable` and everything else works.
With storage configured the server runs the retention sweep on start and then
every 15 minutes.

## The decisions worth knowing

**Nutrient values are decimal strings, never floats.** `packages/core/src/decimal.ts`
is the only place arithmetic happens. Two devices that see the same entries
produce byte-identical totals (review item R13), and a stray `parseFloat` on a
nutrient value is a lint error.

**AI supplies no numbers.** The model proposes *what* is on the plate and *how
much* of it; every nutrient still comes from `food_nutrient`. That holds three
ways: the structured-output schema in `packages/core/src/photo.ts` has no
nutrient field at all, so the model cannot return one; the API validates the
response and `findNutrientFields` rejects any that slips in; and no column in
`photo_analysis` or `photo_analysis_item` can hold a nutrient value. The model
gets no tools, so text in a photo has nothing to act on.

**A photo becomes a draft, never an entry.** `POST /v1/photo-analyses/:id/run`
asks the model for labels and gram ranges, matches each label against the
catalog (Postgres full-text for candidates, then the same ranking the device
uses, with preparation words as boosts), and stores up to three candidate
foods per item. Below the match threshold an item
comes back *unmatched* and the app makes the person search or remove it —
there is no "use the AI estimate" fallback. Confidence is shown as *Likely /
Possible / Unsure*, the header shows a kcal range until every item is
accepted, and nothing is logged until Confirm. Entries keep an *Estimated*
badge until their grams are edited (`ai_estimate` → `ai_adjusted`).

**Photos are deleted by a job, not by good intentions.** The device resizes
to 1568 px and strips metadata before upload; the original never leaves the
phone. The server copy lives in a private bucket at `user_id/analysis_id.jpg`.
Resolving a draft starts a 24-hour clock; a draft nobody resolves is
abandoned after 24 hours. The retention sweeper (`apps/api/src/retention.ts`)
removes due images from the bucket and only *then* marks the rows deleted, so
a storage outage leaves them due for the next run instead of forgotten. The same
sweep deletes idempotency keys past their 24-hour replay window.
"Delete image now" and account deletion go through the same store; account
deletion removes the images before the rows, inside one transaction, so a
failure rolls everything back and a retry is safe. A person can opt into
keeping a photo (`keepImage`), and it is still removed when the account is.

**Photo analysis is metered.** Thirty analyses per user per day, counted
before the model is called, so a failing image is not free to retry forever.

**Missing is not zero.** A nutrient a source does not report stays absent, and
any day containing such an entry is shown as *incomplete* rather than quietly
summing a smaller number.

**Servings come from the source or not at all.** The Amount step opens on one
of the food's own household servings — "1 hamburger", "1 cup, cooked" — with
grams one tap away. Where the source lists no serving, the step opens on 100 g
rather than inventing one (spec 2.6.5). FNDDS writes some portion labels as
numeric codes and uses a literal "Quantity not specified" row; both are dropped,
because neither tells a person anything.

**Entries snapshot their food.** A log entry copies the per-100 g values it used.
A later catalog update never changes a past day — there is a test for exactly
that.

**Goals are dated.** Editing goals opens a new profile effective today; a day
read later is still scored against the goals that applied when it was logged.

**Sync is an outbox and a cursor, not a CRDT.** Each write records itself in an
`outbox` row inside the same transaction, so a crash cannot lose a change.
Push assigns every row the next value of one global sequence; pull asks for
everything above the device's cursor. Conflicts are row-level last-writer-wins
by server arrival order — single-user data is nearly append-only, and field
level merging was cut for that reason (review R6).

**A recipe is a food.** It carries `kind = 'recipe'`, its nutrients are
computed from its ingredients and recomputed on every change, and it gets a
"1 serving" portion from its yield. Everything downstream — logging, snapshots,
totals, sync — treats it as an ordinary food and needs to know nothing about
recipes. Its generated serving row is updated in place rather than replaced,
because entries logged against it hold that portion's id.

**Charts carry their meaning three ways.** Over-target bars cross the target
line, are hatched, and say "over target" when read aloud. The chart colours are
their own tokens, not the UI accent: the accent is deliberately low-chroma and
reads grey at mark size, and accent-vs-over failed a colourblindness check. The
replacements were chosen by running the palette validator against each surface
(`packages/tokens/src/index.ts` records the numbers).

**Row-level security is the second layer, not the only one.** The API checks
the JWT, and then Postgres checks again: the API connects as a role that does
not own the tables, and every user table has a policy keyed to the caller.
Thirteen tests attack that boundary directly as a second user.

**The catalog rebuild is byte-reproducible.** Row ids are derived from provider
and source reference rather than from the clock, so CI can prove the committed
`catalog.sqlite` matches the committed fixtures.

## Food data

The bundled catalog holds **13,566 foods** from three pinned USDA releases:

| Dataset | Foods | What it is good for |
| --- | --- | --- |
| Foundation 2026-04-30 | 395 | lab-analyzed whole foods |
| SR Legacy 2018-04 | 7,793 | ingredients, and named restaurant items |
| FNDDS (survey) 2024-10-31 | 5,430 | what people actually eat: burgers, sandwiches, coffee |

**98% of foods carry at least one household serving**, which is what makes
logging by serving the default rather than a nicety.

22 records were quarantined rather than served — mostly real USDA rows whose
carbohydrate-by-difference is negative, which is plausible as research data and
not as a food you log. `apps/mobile/assets/catalog-quarantine.json` lists them
with reasons.

The releases are pinned in `tools/fdc-import/src/fetch-bulk.mjs`. Bumping one
moves every nutrient number in the app, so it belongs in a commit of its own.
CI refetches them and rebuilds, and fails if the result differs from the
committed file byte for byte.

`fixtures/` keeps a small committed slice of real records for the golden tests,
and `pnpm catalog:seed` builds a working catalog from it with no network at all.

- USDA FoodData Central — public domain (CC0).
- Open Food Facts — ODbL; attributed in Settings.

### Size

6.34 MB in the app download, 22.4 MB on disk. Spec 2.3 budgets the catalog at
"< 15 MB compressed" and 2.13 budgets the whole download at 60 MB; the build
fails if the compressed size goes over, and reports both numbers.

## Tests

| Layer | Where | What it holds |
| --- | --- | --- |
| Engine unit | `packages/core/test` | conversion, scaling, totals, goals, rounding, null propagation |
| Property (fast-check) | `packages/core/test/properties.test.ts` | order independence, linear scaling, day = Σ meals, no float artefacts |
| Golden | `packages/core/test/golden.test.ts` | 50 real FDC records + 20 real OFF products against committed snapshots |
| Repository | `packages/db/test` | outbox atomicity, tombstones and undo, snapshot immutability, goal versioning |
| Schema drift | `packages/db/test/schema-drift.test.ts` | the SQL migrations and the Drizzle mirror cannot diverge |
| Importer | `tools/fdc-import/test` | quarantine, barcode uniqueness, size budget, byte-reproducibility |
| Meal browsing | `packages/db/test` | featured categories first, thin categories hidden, plainest food first |
| Recipes | `packages/db/test/recipes.test.ts` | recompute on every change, yield and servings, a logged day unmoved by later edits |
| Performance | `packages/db/test/performance.test.ts` | the 2.13 budgets against the real 13.5k catalog, with a query-plan check |
| Component | `apps/mobile/__tests__` | accessibility labels, the adjustable gram stepper, over-target copy, safe-area insets, database reactivity |
| API integration | `apps/api/test/api.test.ts` | every endpoint, problem+json, idempotency, rate limits |
| Security — RLS | `apps/api/test/rls.test.ts` | user B reads and writes nothing of user A, as SQL and through the API |
| Convergence | `apps/api/test/convergence.test.ts` | two devices, offline edits on both, identical totals; tombstones; export round-trip |
| Photo boundary | `packages/core/test/photo.test.ts`, `apps/api/test/vision.test.ts` | the schema has no nutrient field, a nutrient in the output fails, portion ranges are repaired, timeouts and refusals are typed |
| Photo drafts | `apps/api/test/photos.test.ts` | catalog matching, unmatched items, nothing written to the log, failures recorded, daily quota, another user refused |
| Retention | `apps/api/test/retention.test.ts` | images removed from the bucket on schedule, abandoned drafts, kept photos, storage outages retried, delete-now, account deletion |
| Image store | `apps/api/test/storage.test.ts` | the Supabase Storage calls: signed upload, read, batch delete, error mapping |
| Photo review | `apps/mobile/__tests__/photo-draft.test.ts` | unsure and unmatched items block Confirm, kcal range vs single number, the Estimated provenance |
| Photo eval | `tools/photo-eval/test` | top-1/top-3 match accuracy, gram error, unmatched rate, regression against a baseline |

CI additionally bundles the app with Metro, because a broken import resolves
fine in `tsc` and fails on device.

## Accessibility and tone

Every chart and ring has a text alternative; tap targets are at least 44 × 44 pt;
the gram stepper exposes increment and decrement actions; motion respects Reduce
Motion; over-target is shown by colour *and* a dashed pattern *and* a word.
Copy states facts ("120 kcal over"), never judgements.

VoiceOver and TalkBack passes are a manual gate before the phase ships and have
not been run in this environment.

## Performance

The budgets in spec 2.13 are enforced by `packages/db/test/performance.test.ts`
against the real catalog, at a tenth of the spec's numbers — the spec's are for
a mid-range phone, and the headroom is what makes them survivable there.

Two things were needed to hold the search budget once the catalog grew to
13.5k foods:

- Energy is looked up only for the rows that survive the ranking limit. Doing
  it per candidate cost one subquery for every match, which took a broad query
  to 103 ms.
- A query must be at least two characters. A single letter matches thousands of
  foods and says almost nothing; the cheapest way to stay in budget is not to
  run it.

Worst case went from 103 ms to 9 ms with identical ranking.

## Deviations from the spec, and why

**Export returns the document, not a signed URL to a zip.** The spec has
`GET /v1/me/export` hand back a link to object storage. The bucket that
arrived with photo analysis holds meal photos only, and the export is small
enough to return directly: the JSON document, with the log entries also
rendered as CSV inside it. The round-trip test asserts the exported numbers
reproduce the totals the app showed. Photo drafts and images are not in the
export.

**Signed upload URLs last two hours, not five minutes.** Spec 2.8 asks for
5-minute signed URLs. Supabase fixes signed *upload* URLs at two hours and
offers no setting, so the API reports the real expiry rather than the wished
one. Each URL is still single-object and single-analysis, and the bucket is
private.

**Sign-in is a one-time code by email.** Sign in with Apple and Google are the
same Supabase flow with a provider token, but both need native configuration
and a development build to test honestly. Email codes work in Expo Go today;
the other two are a config change, not a rewrite.

## Not verified here

Every automated test passes locally (see [Running it](#running-it)), but CI
on GitHub has not passed yet (see [Status & next steps](#status--next-steps)),
and:

- It has not been run against a real Supabase project. Auth is exercised with
  locally-signed HS256 tokens, which is exactly what Supabase issues, but the
  hosted `/auth/v1/otp` flow has not been hit for real.
- Barcode scanning has not been tested against a physical barcode.
- Photo analysis has not been run against a real model or real Supabase
  Storage. The model adapter is tested against a mocked SDK and the store
  against a recorded fake of its REST API; the sweeper is tested against real
  Postgres with an in-memory store.
- **The Phase 4 eval baseline is not recorded.** The spec's set is 100
  personal meal photos with weighed portions, which only the owner can
  collect. `tools/photo-eval/fixtures` holds a few hand-written meals that
  prove the harness works and say nothing about any model. `--live` mode is
  not wired into the runner yet.
- The app does not yet tell the server when someone backs out of a review
  screen (the sweeper abandons the draft after 24 hours instead), and the
  "keep my photos" opt-in exists in the API but has no switch in Settings.
- The speed targets (5.4) and the VoiceOver / TalkBack checklist still need a
  real device. The 2.13 budgets are measured, but on a developer machine
  against a slowdown assumption, not on the mid-range Android the spec names.
- Motion is stubbed out under Jest: Reanimated 4 cannot be imported in that
  environment, so `apps/mobile/__mocks__` stands in for it and animation itself
  is only verified by running the app.

## Status & next steps

*Last reviewed 2026-12-01, at commit `71f0cda`.*

**Current state: feature-complete through Phase 4, not yet releasable.** All
the spec's features are implemented and the local suite is green, but nothing
has been run on a real device, against a hosted Supabase project, or against a
live vision model. CI on `main` is green as of 2026-12-01.

- **CI is green on `main`.** The `version: 12` clash with `packageManager`
  is gone, `allowBuilds` approves the `@embedded-postgres` platform binaries
  so the frozen-lockfile install passes on Linux runners, and the search
  latency budget has 2x headroom for shared runners.
- **Recent work (Oct 21 – Nov 24)** has been a long run of small hardening
  commits: locale-safe number entry and a retry screen on database failure,
  stricter shared Zod schemas for sync and the API, safer `PORT`/storage
  configuration in `apps/api/src/server.ts`, touch-target and screen-reader
  fixes, and extra tests. Many came from automated `claude/*` branches merged
  on 2026-11-04.
- **Open branches.** None. On 2026-11-30 all `origin/claude/hopeful-thompson-*`
  branches were deleted: 23 were fully merged, and the other 9 were superseded
  by commits already on `main` or added only tests.
- **Audit.** `docs/CODEBASE_AUDIT_AND_MVP_PLAN.md` is a detailed audit from
  2026-10-20 (findings AUD-001 to AUD-036, work packages WP-1 to WP-12, a
  go/no-go checklist). It predates about 300 commits, so some findings are
  fixed (the API entry point, storage and retention sweeper, number-entry
  crashes, the core coverage gate). Spot checks on 2026-11-24 found these still open or since fixed:

| Finding | State | What is left |
| --- | --- | --- |
| AUD-001 | fixed | Nothing: the stored idempotency key is bound to its batch. |
| AUD-006 | fixed | Nothing: a per-user advisory lock orders sync pushes. |
| AUD-007 | fixed | Nothing: number fields accept "," as the decimal separator and refuse malformed text, repositories reject negative or garbage numbers, `readDay` skips unreadable rows instead of throwing, and a route-level error boundary shows a retry screen. |
| AUD-008 | fixed (water chip, one-tap re-log, day advance) | Nothing: the water chip and one-tap re-log write to the viewed day; the post-midnight day advance moves a viewer sitting on yesterday's "today" to the new day, on tab focus and when the app returns to the foreground. |
| AUD-010 | fixed | Nothing: History averages and the energy chart skip days that don't report a nutrient instead of counting it as zero. |
| AUD-011 | fixed | Nothing: a food used by a recipe can't be deleted, and a recipe can't contain itself or form an ingredient cycle. |
| AUD-013 | partly fixed | The first-launch catalog copy goes to a temporary file and is renamed only when complete, so an interrupted copy is no longer taken for a finished database. There is still no catalog update path for existing installs. |
| AUD-014 | mostly fixed | A failed migration rolls back, and a database that cannot be opened shows an error screen with a retry. The export escape hatch is still missing. |
| AUD-015 | "Search for this food" fixed | The picker hands the chosen food back to the photo review screen instead of adding it to a recipe. |
| AUD-018 | fixed | Nothing: a stored photo over 5 MB is refused before it is sent to the model. |
| AUD-019 | partly fixed | Account deletion now clears every user-scoped table, including photo analyses and quota, and removes stored photos first, and a test fails if a migration adds a table the deletion misses. The Supabase auth user is still not deleted. The re-auth check now reads the token's `amr` sign-in time, falling back to `iat` only when Supabase sends none. |
| AUD-020 | fixed | The account export includes photo analyses and their items; images are still not exported. |
| AUD-021 | fixed | Nothing: JWT verification accepts only HS256. |
| AUD-022 | fixed | Nothing: a user's custom food is never cached under its barcode. |
| AUD-023 | partly fixed | The photo analysis call no longer retries inside the SDK, and `/run` on an already analyzed photo returns the stored draft instead of re-calling the model. The model call still runs inside a DB transaction. |
| AUD-026 | fixed | Nothing: a failed upload or offline fetch shows an error instead of a stuck "Uploading…", the PUT result is checked, photos are sized by their long edge, confirm is guarded against double-taps, and retry reuses the prepared photo unless it was judged not to be food. |
| AUD-027 | fixed | Nothing: the camera permission text now covers barcode scans and uploaded meal photos. |
| AUD-028 | mostly fixed | The core coverage gate passes at 100%, `pnpm/action-setup` reads the pinned `packageManager` instead of a separate `version:`, and CI on `main` is green. The wall-clock search-latency gate still runs in PR CI rather than a pinned benchmark job. |
| AUD-029 | fixed, with gaps | Unhandled API errors are logged as name, message and stack only, so request data and credentials stay out of the logs; request bodies over 1 MiB get a 413, search text is capped, and non-uuid path ids get a 4xx instead of a 500; setting `MIN_APP_VERSION` makes the API answer older apps with a 426. Sentry, backups, tombstone purges and durable rate limits are still missing. |
| AUD-032 | fixed | Nothing: the destructive seed command is fixed; `pnpm catalog:seed` writes to a temp path, not the shipped catalog. |
| AUD-033 | fixed | Nothing: the tracked `catalog.sqlite-shm`/`-wal` files are fixed. |
| AUD-034 | fixed | Nothing: a blank goals field means no goal, not a zero target. |
| AUD-035 | partly fixed | The barcode scanner no longer re-hits the API every frame after a failed lookup, the past-day screen refuses an invalid date, history rows say "over target" in text, swipe-delete has an accessible `delete` action, the Amount keyboard's Done key adds the entry, the energy ring text shrinks to fit, the scanner has a torch toggle, deleting from the entry screen or removing a water entry offers Undo, and copy-from-yesterday is also offered on meals that already have entries. Still open: units and photo-retention settings and "change food" on the entry screen. |

Other findings have not been re-checked.

Next steps, in priority order:

- [ ] Re-check each AUD finding in `docs/CODEBASE_AUDIT_AND_MVP_PLAN.md`
      (now committed) against `main` and mark it fixed or open.
- [ ] Run the app on a real device: two weeks of daily use, the speed targets,
      and the VoiceOver/TalkBack checklist (spec Phase 1 exit criteria).
- [ ] Stand up a hosted Supabase project and deploy the API; deployment target
      is TBD. Then validate email sign-in, sync, barcode lookup and photo
      storage end to end.
- [ ] Collect the labeled photo set (spec: 100 weighed meals), wire `--live`
      into `tools/photo-eval`, and record a baseline before any photo beta.
