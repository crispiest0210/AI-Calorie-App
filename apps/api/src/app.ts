/**
 * The API (spec 4). One Hono app, deployable as a Supabase Edge Function or on
 * Node; every route but health requires a bearer token, and every handler runs
 * inside a transaction that declares the caller so RLS applies.
 */
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { Pool } from 'pg';
import { MATCH_THRESHOLD, pullResponse, pushRequest } from '@nt/core';
import { bearerToken, verifyToken, type AuthConfig, type AuthenticatedUser } from './auth';
import { withUser } from './db';
import { ApiError, problemResponse } from './errors';
import { RateLimiter } from './rate-limit';
import { replay, remember } from './idempotency';
import * as sync from './routes/sync';
import * as foods from './routes/foods';
import * as me from './routes/me';
import * as photos from './routes/photos';
import * as matching from './routes/matching';
import type { ImageStore } from './storage';
import type { MealImageAnalyzer } from './vision/adapter';

export interface AppDeps {
  pool: Pool;
  auth: AuthConfig;
  limiter?: RateLimiter;
  /** Upstream barcode lookup; omitted in tests and offline development. */
  fetchBarcode?: (gtin: string) => Promise<Awaited<ReturnType<typeof foods.detail>> | null>;
  /** Photo analysis; absent means the photo routes report it unavailable. */
  analyzer?: MealImageAnalyzer;
  /**
   * The private image bucket: signed upload URLs, reads during analysis, and
   * every deletion (delete-now, the sweeper, account deletion).
   */
  images?: ImageStore;
  /** Oldest app version allowed to call the API; older clients get a 426. Unset means no gate. */
  minAppVersion?: string;
}

type Env = { Variables: { user: AuthenticatedUser } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Postgres rejects a malformed uuid with an error; to the caller it is simply not found. */
function idParam(value: string): string {
  if (!UUID.test(value)) throw new ApiError('not_found', 'no such resource');
  return value;
}

/** Dotted numeric version ("1.2.3") as numbers, or null when it is not in that shape. */
function parseVersion(value: string): number[] | null {
  return /^\d+(\.\d+)*$/.test(value.trim()) ? value.trim().split('.').map(Number) : null;
}

/** True when `version` is strictly older than `minimum`; unparseable input is never "older". */
export function isOlderVersion(version: string, minimum: string): boolean {
  const have = parseVersion(version);
  const need = parseVersion(minimum);
  if (!have || !need) return false;
  for (let i = 0; i < Math.max(have.length, need.length); i++) {
    const a = have[i] ?? 0;
    const b = need[i] ?? 0;
    if (a !== b) return a < b;
  }
  return false;
}

/** Startup check for `MIN_APP_VERSION`: an unparseable value would silently switch the gate off. */
export function assertValidMinAppVersion(value: string | undefined): void {
  if (value !== undefined && value !== '' && parseVersion(value) === null) {
    throw new Error('MIN_APP_VERSION must be dotted numbers such as 1.2.0');
  }
}

const MAX_IDEMPOTENCY_KEY_LENGTH = 255;
/** Every JSON body is small; photos go straight to storage through a signed URL. */
export const MAX_BODY_BYTES = 1024 * 1024;

export function createApp(deps: AppDeps) {
  const app = new Hono<Env>();
  const limiter = deps.limiter ?? new RateLimiter();

  app.onError((error, c) => {
    if (error instanceof ApiError) return problemResponse(c, error);
    // Name, message and stack only: logging the object would print extra fields such as raw model output.
    console.error('unhandled', error instanceof Error ? `${error.name}: ${error.message}\n${error.stack ?? ''}` : String(error));
    return problemResponse(c, new ApiError('server_error'));
  });

  app.get('/v1/health', (c) => c.json({ status: 'ok' }));

  app.use('/v1/*', async (c, next) => {
    if (c.req.path === '/v1/health') return next();
    const declared = Number(c.req.header('content-length') ?? 0);
    if (declared > MAX_BODY_BYTES) throw new ApiError('payload_too_large', `bodies are limited to ${MAX_BODY_BYTES} bytes`);
    const appVersion = c.req.header('x-app-version');
    if (deps.minAppVersion !== undefined && appVersion !== undefined && isOlderVersion(appVersion, deps.minAppVersion)) {
      throw new ApiError('upgrade_required', `update the app to ${deps.minAppVersion} or newer`);
    }
    const user = await verifyToken(bearerToken(c.req.header('authorization')), deps.auth);
    c.set('user', user);
    await next();
  });

  // A chunked body declares no length, so also count the bytes as they are read.
  app.use(
    '/v1/*',
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: () => {
        throw new ApiError('payload_too_large', `bodies are limited to ${MAX_BODY_BYTES} bytes`);
      },
    }),
  );

  app.get('/v1/foods/search', async (c) => {
    const user = c.get('user');
    limiter.check(user.id, 'search');
    const query = c.req.query('q') ?? '';
    const rawLimit = c.req.query('limit') ?? '25';
    // "1abc" or "2.5" is garbage like "abc", not a limit of 1 or 2: both fall back to the default.
    const limit = /^-?\d+$/.test(rawLimit) ? Number.parseInt(rawLimit, 10) : 25;
    const results = await withUser(deps.pool, user.id, (sql) => foods.search(sql, query, limit));
    return c.json({ results });
  });

  app.get('/v1/foods/barcode/:gtin', async (c) => {
    const user = c.get('user');
    limiter.check(user.id, 'barcode');
    const food = await withUser(deps.pool, user.id, (sql) =>
      foods.lookupBarcode(sql, c.req.param('gtin'), { ...(deps.fetchBarcode ? { fetchUpstream: deps.fetchBarcode } : {}) }),
    );
    // Thrown out here, after the transaction that recorded the miss committed.
    if (food === null) throw new ApiError('not_found', 'no product for that barcode');
    return c.json(food);
  });

  app.get('/v1/foods/:id', async (c) => {
    const user = c.get('user');
    const food = await withUser(deps.pool, user.id, (sql) => foods.detail(sql, idParam(c.req.param('id'))));
    return c.json(food);
  });

  app.post('/v1/sync/push', async (c) => {
    const user = c.get('user');
    limiter.check(user.id, 'sync');
    const parsed = pushRequest.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw new ApiError('validation_failed', parsed.error.issues[0]?.message);

    const key = c.req.header('idempotency-key');
    // The key is stored as primary-key text, so cap it rather than index arbitrary header sizes.
    if (key !== undefined && key.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
      throw new ApiError('validation_failed', `Idempotency-Key must be at most ${MAX_IDEMPOTENCY_KEY_LENGTH} characters`);
    }
    const response = await withUser(deps.pool, user.id, async (sql) => {
      const previous = await replay(sql, user.id, key);
      if (previous !== null) return previous;
      const result = await sync.push(sql, user.id, parsed.data);
      await remember(sql, user.id, key, result);
      return result;
    });
    return c.json(response);
  });

  app.get('/v1/sync/pull', async (c) => {
    const user = c.get('user');
    limiter.check(user.id, 'sync');
    const rawCursor = c.req.query('cursor') ?? '0';
    const cursor = Number(rawCursor);
    // Digits only and a safe integer: "12abc" or 1e20 must not slip through to Postgres as a bigint.
    if (!/^\d+$/.test(rawCursor) || !Number.isSafeInteger(cursor)) {
      throw new ApiError('validation_failed', 'cursor must be a non-negative integer');
    }
    const result = await withUser(deps.pool, user.id, (sql) => sync.pull(sql, user.id, cursor));
    return c.json(pullResponse.parse(result));
  });

  app.post('/v1/photos/upload-url', async (c) => {
    const user = c.get('user');
    if (deps.images === undefined) throw new ApiError('upstream_unavailable', 'photo analysis is not configured');

    const analysisId = crypto.randomUUID();
    const storagePath = `${user.id}/${analysisId}.jpg`;
    const signed = await deps.images.createUploadUrl(storagePath);
    await withUser(deps.pool, user.id, (sql) => photos.createAnalysis(sql, user.id, analysisId, storagePath));
    return c.json({ analysisId, uploadUrl: signed.uploadUrl, expiresAt: signed.expiresAt });
  });

  app.post('/v1/photo-analyses/:id/run', async (c) => {
    const user = c.get('user');
    if (deps.analyzer === undefined || deps.images === undefined) {
      throw new ApiError('upstream_unavailable', 'photo analysis is not configured');
    }
    const analysisId = idParam(c.req.param('id'));

    const storagePath = await withUser(deps.pool, user.id, async (sql) => {
      // The quota is taken before the model is called, so a failed analysis
      // still costs the caller a slot — otherwise a bad image is free to retry
      // forever (review item R12).
      await photos.checkQuota(sql, user.id, new Date().toISOString().slice(0, 10));
      const { rows } = await sql.query<{ storage_path: string | null }>(
        'select storage_path from photo_analysis where id = $1 and user_id = $2',
        [analysisId, user.id],
      );
      if (rows[0] === undefined) throw new ApiError('not_found', 'no such analysis');
      if (rows[0].storage_path === null) throw new ApiError('not_found', 'this image has been deleted');
      return rows[0].storage_path;
    });

    const image = await deps.images.read(storagePath);
    const outcome = await withUser(deps.pool, user.id, (sql) =>
      photos.runAnalysis(sql, user.id, analysisId, {
        analyzer: deps.analyzer!,
        image,
        matchThreshold: MATCH_THRESHOLD,
        match: (label, preparation) => matching.matchLabel(sql, label, preparation),
      }),
    );
    // Thrown out here, after the transaction recording the failure committed.
    if (!outcome.ok) throw photos.failureToProblem(outcome.failure);
    return c.json(outcome.draft);
  });

  app.get('/v1/photo-analyses/:id', async (c) => {
    const user = c.get('user');
    const draft = await withUser(deps.pool, user.id, (sql) => photos.readDraft(sql, user.id, idParam(c.req.param('id'))));
    return c.json(draft);
  });

  app.post('/v1/photo-analyses/:id/resolve', async (c) => {
    const user = c.get('user');
    // A JSON `null` body parses fine, so fall back to an empty object for it too.
    const body = ((await c.req.json().catch(() => null)) ?? {}) as { status?: string; keepImage?: boolean };
    if (body.status !== 'confirmed' && body.status !== 'abandoned') {
      throw new ApiError('validation_failed', 'status must be confirmed or abandoned');
    }
    await withUser(deps.pool, user.id, (sql) =>
      photos.resolveAnalysis(sql, user.id, idParam(c.req.param('id')), body.status as 'confirmed' | 'abandoned', {
        keepImage: body.keepImage === true,
      }),
    );
    return c.body(null, 204);
  });

  app.delete('/v1/photos/:id', async (c) => {
    const user = c.get('user');
    if (deps.images === undefined) throw new ApiError('upstream_unavailable', 'photo analysis is not configured');
    const images = deps.images;
    const { removed } = await withUser(deps.pool, user.id, (sql) =>
      photos.deleteImageNow(sql, user.id, idParam(c.req.param('id')), images),
    );
    // Thrown after the commit, so the image stays due and the sweeper retries.
    if (!removed) throw new ApiError('upstream_unavailable', 'the image could not be deleted yet; it will be removed shortly');
    return c.body(null, 204);
  });

  app.get('/v1/me/export', async (c) => {
    const user = c.get('user');
    const document = await withUser(deps.pool, user.id, (sql) => me.exportAll(sql, user.id));
    return c.json(document);
  });

  app.delete('/v1/me', async (c) => {
    const user = c.get('user');
    await withUser(deps.pool, user.id, (sql) =>
      me.deleteAccount(sql, user.id, user.authenticatedAt, { ...(deps.images ? { images: deps.images } : {}) }),
    );
    return c.body(null, 204);
  });

  return app;
}

export type App = ReturnType<typeof createApp>;

