/**
 * Sync failures must never block logging (spec 2.11): each failure kind maps
 * to a quiet state, and only an auth failure signs the user out.
 */
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { AppState, Text } from 'react-native';

const mockSync = jest.fn();
const mockSignOut = jest.fn().mockResolvedValue(undefined);
const mockActiveSourceRelease = jest.fn();
const mockDb = { marker: 'db' };
const mockPendingCount = jest.fn(() => 3);
const mockGetAccessToken = jest.fn();
let mockSession: { userId: string } | null = { userId: 'u1' };

jest.mock('@nt/db', () => ({
  foods: { activeSourceRelease: (...args: unknown[]) => mockActiveSourceRelease(...args) },
  outboxRepo: { pendingCount: () => mockPendingCount() },
  sync: {
    SyncError: class SyncError extends Error {
      kind: string;
      status?: number;
      constructor(kind: string, message: string, status?: number) {
        super(message);
        this.kind = kind;
        this.status = status;
      }
    },
    HttpTransport: class {},
    sync: (...args: unknown[]) => mockSync(...args),
  },
}));
jest.mock('@/db/provider', () => ({ useDb: () => mockDb }));
jest.mock('@/config', () => ({ config: { apiBaseUrl: 'https://api.test', appVersion: '1.0.0' } }));
jest.mock('@/auth/provider', () => ({
  useSession: () => ({ session: mockSession, getAccessToken: mockGetAccessToken, signOut: mockSignOut }),
}));

import { sync as syncClient } from '@nt/db';
import { SyncProvider, useSync } from '@/sync/provider';

function Probe() {
  const { state, message, pending } = useSync();
  return (
    <Text testID="status">
      {state}|{message ?? ''}|{pending}
    </Text>
  );
}

function renderProvider() {
  render(
    <SyncProvider>
      <Probe />
    </SyncProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSession = { userId: 'u1' };
  mockActiveSourceRelease.mockReturnValue('rel-1');
});

describe('SyncProvider', () => {
  it('goes idle after a successful sync and reports the outbox depth', async () => {
    mockSync.mockResolvedValue({ pushed: 1, pulled: 0, cursor: 1, reset: false });
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('idle||3'));
    expect(mockSync).toHaveBeenCalledWith(expect.anything(), expect.anything(), { userSourceReleaseId: 'rel-1' });
  });

  it('stays signed out and does not sync without a session', async () => {
    mockSession = null;
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('signed_out||3'));
    expect(mockSync).not.toHaveBeenCalled();
  });

  it('signs the user out on an auth failure', async () => {
    mockSync.mockRejectedValue(new syncClient.SyncError('auth' as never, 'expired', 401));
    renderProvider();
    await waitFor(() => expect(mockSignOut).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('signed_out|Signed out. Sign in again to keep syncing.|3'));
  });

  it('stays signed in and offline when no token could be produced', async () => {
    mockSync.mockRejectedValue(new syncClient.SyncError('auth' as never, 'not signed in'));
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('offline||3'));
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it.each(['offline', 'timeout'])('treats a %s failure as quietly offline', async (kind) => {
    mockSync.mockRejectedValue(new syncClient.SyncError(kind as never, 'no network'));
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('offline||3'));
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it('surfaces other sync errors with their message', async () => {
    mockSync.mockRejectedValue(new syncClient.SyncError('server' as never, 'boom'));
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('error|boom|3'));
  });

  it('reports an error when the catalog has not finished loading', async () => {
    mockActiveSourceRelease.mockReturnValue(null);
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('error|catalog is still loading|3'));
    expect(mockSync).not.toHaveBeenCalled();
  });

  it('falls back to a generic message when something other than an Error is thrown', async () => {
    mockSync.mockRejectedValue('nope');
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('error|Sync failed|3'));
  });

  it('does nothing and reports signed out when syncNow is called without a session', async () => {
    mockSession = null;
    let syncNow: () => Promise<void> = async () => {};
    function Capture() {
      syncNow = useSync().syncNow;
      return null;
    }
    render(
      <SyncProvider>
        <Capture />
        <Probe />
      </SyncProvider>,
    );
    await act(async () => {
      await syncNow();
    });
    expect(screen.getByTestId('status')).toHaveTextContent('signed_out||3');
    expect(mockActiveSourceRelease).not.toHaveBeenCalled();
    expect(mockSync).not.toHaveBeenCalled();
  });

  it('syncs again when the app returns to the foreground', async () => {
    let onChange: (next: string) => void = () => {};
    const remove = jest.fn();
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, handler: (next: string) => void) => {
      onChange = handler;
      return { remove };
    }) as never);
    mockSync.mockResolvedValue({ pushed: 0, pulled: 0, cursor: 1, reset: false });
    renderProvider();
    await waitFor(() => expect(mockSync).toHaveBeenCalledTimes(1));

    act(() => onChange('background'));
    expect(mockSync).toHaveBeenCalledTimes(1);
    act(() => onChange('active'));
    await waitFor(() => expect(mockSync).toHaveBeenCalledTimes(2));
    spy.mockRestore();
  });

  it('can sync again after the outbox depth cannot be read', async () => {
    let onChange: (next: string) => void = () => {};
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, handler: (next: string) => void) => {
      onChange = handler;
      return { remove: jest.fn() };
    }) as never);
    mockSync.mockResolvedValue({ pushed: 0, pulled: 0, cursor: 1, reset: false });
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('idle||3'));

    mockPendingCount.mockImplementation(() => {
      throw new Error('db closed');
    });
    act(() => onChange('active'));
    await waitFor(() => expect(mockSync).toHaveBeenCalledTimes(2));
    act(() => onChange('active'));
    await waitFor(() => expect(mockSync).toHaveBeenCalledTimes(3));
    mockPendingCount.mockImplementation(() => 3);
    spy.mockRestore();
  });

  it('skips a poll tick when the outbox depth cannot be read', async () => {
    const ticks: Array<() => void> = [];
    const appState = jest.spyOn(AppState, 'addEventListener').mockImplementation((() => ({ remove: jest.fn() })) as never);
    const realSetInterval = global.setInterval;
    // Capture only the provider's poll; waitFor needs real intervals.
    const spy = jest.spyOn(global, 'setInterval').mockImplementation(((fn: () => void, ms?: number) => {
      if (ms === 5_000) {
        ticks.push(fn);
        return 0 as unknown as ReturnType<typeof setInterval>;
      }
      return realSetInterval(fn, ms);
    }) as never);
    mockSync.mockResolvedValue({ pushed: 0, pulled: 0, cursor: 1, reset: false });
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('idle||3'));
    spy.mockRestore();

    mockPendingCount.mockImplementation(() => {
      throw new Error('db closed');
    });
    appState.mockRestore();
    expect(() => ticks.forEach((tick) => tick())).not.toThrow();
    mockPendingCount.mockImplementation(() => 3);
  });

  it('syncs on a poll tick only when changes are waiting and no sync is running', async () => {
    const ticks: Array<() => void> = [];
    const appState = jest.spyOn(AppState, 'addEventListener').mockImplementation((() => ({ remove: jest.fn() })) as never);
    const realSetInterval = global.setInterval;
    const spy = jest.spyOn(global, 'setInterval').mockImplementation(((fn: () => void, ms?: number) => {
      if (ms === 5_000) {
        ticks.push(fn);
        return 0 as unknown as ReturnType<typeof setInterval>;
      }
      return realSetInterval(fn, ms);
    }) as never);
    mockSync.mockResolvedValue({ pushed: 0, pulled: 0, cursor: 1, reset: false });
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('idle||3'));
    spy.mockRestore();
    appState.mockRestore();
    expect(mockSync).toHaveBeenCalledTimes(1);

    // Nothing waiting: the tick leaves sync alone.
    mockPendingCount.mockImplementation(() => 0);
    act(() => ticks.forEach((tick) => tick()));
    expect(mockSync).toHaveBeenCalledTimes(1);

    // Changes waiting while a sync is in flight: one run, not two.
    mockPendingCount.mockImplementation(() => 2);
    let finish: (value: unknown) => void = () => {};
    mockSync.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    act(() => ticks.forEach((tick) => tick()));
    await waitFor(() => expect(mockSync).toHaveBeenCalledTimes(2));
    act(() => ticks.forEach((tick) => tick()));
    expect(mockSync).toHaveBeenCalledTimes(2);
    await act(async () => finish({ pushed: 2, pulled: 0, cursor: 2, reset: false }));
    mockPendingCount.mockImplementation(() => 3);
  });
});

describe('useSync outside the provider', () => {
  it('throws a descriptive error', () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<Probe />)).toThrow('useSync must be used inside SyncProvider');
    jest.restoreAllMocks();
  });
});
