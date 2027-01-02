/** The deployment entrypoint: required env is checked, a bad PORT exits, photo storage needs both keys. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const serve = vi.fn((_options: unknown, _listening?: (info: { port: number }) => void) => ({ close: vi.fn() }));
const createPool = vi.fn(() => ({ end: vi.fn() }));
const createApp = vi.fn((_deps: Record<string, unknown>) => ({ fetch: vi.fn() }));

vi.mock('@hono/node-server', () => ({ serve: (...args: Parameters<typeof serve>) => serve(...args) }));
vi.mock('../src/db', () => ({ createPool: (...args: unknown[]) => (createPool as (...a: unknown[]) => unknown)(...args) }));
vi.mock('../src/retention', () => ({ startRetentionSweeper: () => () => {} }));
vi.mock('../src/app', async () => ({
  ...(await vi.importActual<object>('../src/app')),
  createApp: (...args: unknown[]) => (createApp as (...a: unknown[]) => unknown)(...args),
}));

const ENV_KEYS = [
  'DATABASE_URL',
  'SUPABASE_JWT_SECRET',
  'SUPABASE_JWT_ISSUER',
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'ANTHROPIC_API_KEY',
  'MIN_APP_VERSION',
  'PORT',
];
const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

async function boot(env: Record<string, string>) {
  for (const key of ENV_KEYS) delete process.env[key];
  Object.assign(process.env, { DATABASE_URL: 'postgres://x', SUPABASE_JWT_SECRET: 'x'.repeat(40), ...env });
  vi.resetModules();
  await import('../src/server');
}

describe('server entrypoint', () => {
  beforeEach(() => {
    serve.mockClear();
    createPool.mockClear();
    createApp.mockClear();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  it('refuses to start without a database URL or JWT secret', async () => {
    await expect(boot({ DATABASE_URL: '' })).rejects.toThrow('DATABASE_URL is not set');
    await expect(boot({ SUPABASE_JWT_SECRET: '' })).rejects.toThrow('SUPABASE_JWT_SECRET is not set');
    expect(serve).not.toHaveBeenCalled();
  });

  it('listens on the default port, with photos off when storage is not configured', async () => {
    await boot({});
    expect(serve.mock.calls[0]![0]).toMatchObject({ port: 8787 });
    expect(createApp.mock.calls[0]![0]).not.toHaveProperty('images');
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('warns, without values, when only one of the storage settings is present', async () => {
    await boot({ SUPABASE_URL: 'https://secret-project.example.com' });
    const warning = vi.mocked(console.warn).mock.calls[0]![0] as string;
    expect(warning).toContain('SUPABASE_SERVICE_ROLE_KEY');
    expect(warning).not.toContain('secret-project');
    expect(createApp.mock.calls[0]![0]).not.toHaveProperty('images');
  });

  it('wires photo storage when both settings are present', async () => {
    await boot({ SUPABASE_URL: 'https://p.example.com', SUPABASE_SERVICE_ROLE_KEY: 'k', PORT: '9000' });
    expect(createApp.mock.calls[0]![0]).toHaveProperty('images');
    expect(serve.mock.calls[0]![0]).toMatchObject({ port: 9000 });
  });

  it.each(['abc', '0', '70000', '80.5', '-1'])('exits on PORT %s', async (port) => {
    const exit = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`exit ${code}`);
    }) as never);
    await expect(boot({ PORT: port })).rejects.toThrow('exit 1');
    expect(exit).toHaveBeenCalledWith(1);
    expect(serve).not.toHaveBeenCalled();
  });

  it('wires the analyzer and warns when ANTHROPIC_API_KEY is set without photo storage', async () => {
    await boot({ ANTHROPIC_API_KEY: 'k' });
    expect(vi.mocked(console.warn).mock.calls[0]![0]).toContain('photo analysis disabled');
    expect(createApp.mock.calls[0]![0]).toHaveProperty('analyzer');
    expect(createApp.mock.calls[0]![0]).not.toHaveProperty('images');
  });

  it('does not warn about analysis when storage is configured too', async () => {
    await boot({ ANTHROPIC_API_KEY: 'k', SUPABASE_URL: 'https://p.example.com', SUPABASE_SERVICE_ROLE_KEY: 'k' });
    expect(console.warn).not.toHaveBeenCalled();
    expect(createApp.mock.calls[0]![0]).toHaveProperty('analyzer');
    expect(createApp.mock.calls[0]![0]).toHaveProperty('images');
  });

  it('rejects a malformed MIN_APP_VERSION at startup', async () => {
    await expect(boot({ MIN_APP_VERSION: 'new' })).rejects.toThrow('MIN_APP_VERSION');
  });
});
