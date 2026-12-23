/**
 * The SIGINT/SIGTERM handler: stop the sweeper, stop accepting connections, and
 * end the pool only once in-flight requests have finished. Repeated signals do nothing.
 */
export interface ShutdownParts {
  stopSweeper: () => void;
  server: { close: (done: (err?: Error) => void) => unknown };
  pool: { end: () => Promise<void> };
  onError?: () => void;
}

export function createShutdown(parts: ShutdownParts): () => void {
  let started = false;
  return () => {
    if (started) return;
    started = true;
    parts.stopSweeper();
    parts.server.close(() => {
      parts.pool.end().catch(() => parts.onError?.());
    });
  };
}
