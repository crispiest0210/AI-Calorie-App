/** Shutdown ends the pool once, after the server has drained, however many signals arrive. */
import { describe, expect, it, vi } from 'vitest';
import { createShutdown } from '../src/shutdown';

function parts() {
  let finishClose: () => void = () => {};
  const stopSweeper = vi.fn();
  const end = vi.fn(async () => {});
  const close = vi.fn((done: () => void) => {
    finishClose = done;
  });
  return { stopSweeper, end, close, finish: () => finishClose(), shutdown: createShutdown({ stopSweeper, server: { close }, pool: { end } }) };
}

describe('createShutdown', () => {
  it('keeps the pool open until the server has finished closing', () => {
    const p = parts();
    p.shutdown();
    expect(p.stopSweeper).toHaveBeenCalledTimes(1);
    expect(p.close).toHaveBeenCalledTimes(1);
    expect(p.end).not.toHaveBeenCalled();
    p.finish();
    expect(p.end).toHaveBeenCalledTimes(1);
  });

  it('ignores a second signal', () => {
    const p = parts();
    p.shutdown();
    p.shutdown();
    p.finish();
    expect(p.close).toHaveBeenCalledTimes(1);
    expect(p.end).toHaveBeenCalledTimes(1);
  });

  it('reports a failing pool.end instead of leaving a rejection unhandled', async () => {
    const onError = vi.fn();
    const shutdown = createShutdown({
      stopSweeper: () => {},
      server: { close: (done) => done() },
      pool: { end: () => Promise.reject(new Error('boom')) },
      onError,
    });
    shutdown();
    await Promise.resolve();
    await Promise.resolve();
    expect(onError).toHaveBeenCalledTimes(1);
  });
});
