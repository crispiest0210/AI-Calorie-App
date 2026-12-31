/**
 * Settings screen: account section per build/session state, queue and catalog
 * summaries, export (sign-in gate, failure, share) and the account-deletion
 * confirmation including the stale-session 401 path.
 */
import { Alert, Share } from 'react-native';
import { act, fireEvent, render as rtlRender, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

const mockPush = jest.fn();
const mockSignOut = jest.fn(async () => {});
const mockSyncNow = jest.fn(async () => {});
const mockGetAccessToken = jest.fn<Promise<string | null>, []>(async () => 'tok');
let mockSession: { userId: string; email: string | null } | null = null;
let mockAccountsEnabled = true;
let mockCatalog: { quality_tier: string; n: number }[] = [];
let mockReleases: { provider: string; dataset: string | null; version: string | null }[] = [];
let mockQueued = 0;
let mockCursor = 0;
let mockLastSyncedAt: number | null = null;
let mockSyncMessage: string | null = null;
let mockSyncState = 'idle';

jest.mock('@/db/provider', () => ({
  useDbQuery: (read: (db: unknown) => unknown) =>
    read({
      all: (query: unknown) => (JSON.stringify(query).includes('source_release') ? mockReleases : mockCatalog),
    }),
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@nt/db', () => ({
  outboxRepo: { pendingCount: () => mockQueued },
  sync: { pullCursor: () => mockCursor },
}));
jest.mock('@/auth/provider', () => ({
  useSession: () => ({ session: mockSession, signOut: mockSignOut, getAccessToken: mockGetAccessToken }),
}));
jest.mock('@/sync/provider', () => ({
  useSync: () => ({ state: mockSyncState, pending: mockQueued, message: mockSyncMessage, lastSyncedAt: mockLastSyncedAt, syncNow: mockSyncNow }),
}));
jest.mock('@/config', () => ({
  get accountsEnabled() {
    return mockAccountsEnabled;
  },
  config: { apiBaseUrl: 'https://api.test' },
}));

import SettingsScreen from '../app/(tabs)/settings';

const metrics = {
  frame: { x: 0, y: 0, width: 393, height: 852 },
  insets: { top: 59, left: 0, right: 0, bottom: 34 },
};

function render(ui: React.ReactElement) {
  return rtlRender(<SafeAreaProvider initialMetrics={metrics}>{ui}</SafeAreaProvider>);
}

const signedIn = { userId: 'u1', email: 'viet@example.com' };
let alertSpy: jest.SpyInstance;
let fetchMock: jest.Mock;

describe('SettingsScreen', () => {
  beforeEach(() => {
    mockPush.mockClear();
    mockSignOut.mockClear();
    mockSyncNow.mockClear();
    mockGetAccessToken.mockReset();
    mockGetAccessToken.mockResolvedValue('tok');
    mockSession = null;
    mockAccountsEnabled = true;
    mockCatalog = [];
    mockReleases = [];
    mockQueued = 0;
    mockCursor = 0;
    mockLastSyncedAt = null;
    mockSyncMessage = null;
    mockSyncState = 'idle';
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    fetchMock = jest.fn();
    (globalThis as { fetch: unknown }).fetch = fetchMock;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('opens goals and recipes from the top card', () => {
    render(<SettingsScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Goals' }));
    fireEvent.press(screen.getByRole('button', { name: 'Recipes' }));
    expect(mockPush).toHaveBeenNthCalledWith(1, '/goals');
    expect(mockPush).toHaveBeenNthCalledWith(2, '/recipes');
  });

  it('explains local mode when the build has no API address', () => {
    mockAccountsEnabled = false;
    render(<SettingsScreen />);
    expect(screen.getByText(/runs in local mode/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
  });

  it('offers sign-in when signed out and hides export and delete', () => {
    render(<SettingsScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(mockPush).toHaveBeenCalledWith('/sign-in');
    expect(screen.queryByRole('button', { name: 'Export everything' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete account' })).toBeNull();
  });

  it('syncs when the sync badge is tapped', () => {
    mockSession = signedIn;
    render(<SettingsScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Synced' }));
    expect(mockSyncNow).toHaveBeenCalledTimes(1);
  });

  it('shows the account, sync cursor and sign-out when signed in', () => {
    mockSession = signedIn;
    mockCursor = 42;
    render(<SettingsScreen />);
    expect(screen.getByText('Signed in as viet@example.com')).toBeTruthy();
    expect(screen.getByText(/Not synced yet/)).toBeTruthy();
    expect(screen.getByText(/cursor 42/)).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Sync now' }));
    expect(mockSyncNow).toHaveBeenCalled();
    fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
    expect(mockSignOut).toHaveBeenCalled();
  });

  it('shows only the time for a sync today, and the date too for an older one', () => {
    mockSession = signedIn;
    const now = new Date();
    mockLastSyncedAt = now.getTime();
    const { unmount } = render(<SettingsScreen />);
    expect(screen.getByText(new RegExp(`Last synced ${now.toLocaleTimeString()}`))).toBeTruthy();
    unmount();
    const old = new Date(now.getTime() - 2 * 86_400_000);
    mockLastSyncedAt = old.getTime();
    render(<SettingsScreen />);
    expect(screen.getByText(new RegExp(`Last synced ${old.toLocaleDateString()} ${old.toLocaleTimeString()}`))).toBeTruthy();
  });

  it('shows the sync error message only when there is one', () => {
    mockSession = signedIn;
    const { unmount } = render(<SettingsScreen />);
    expect(screen.queryByText('Server unreachable')).toBeNull();
    unmount();
    mockSyncMessage = 'Server unreachable';
    render(<SettingsScreen />);
    expect(screen.getByText('Server unreachable')).toBeTruthy();
  });

  it('labels the sync button "Syncing…" while a sync is running', () => {
    mockSession = signedIn;
    mockSyncState = 'syncing';
    render(<SettingsScreen />);
    expect(screen.getAllByRole('button', { name: 'Syncing…' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Sync now' })).toBeNull();
  });

  it('falls back to the user id when the account has no email', () => {
    mockSession = { userId: 'u9', email: null };
    render(<SettingsScreen />);
    expect(screen.getByText('Signed in as u9')).toBeTruthy();
  });

  it('pluralises the waiting-change count', () => {
    mockQueued = 1;
    const { rerender } = render(<SettingsScreen />);
    expect(screen.getByText('1 change waiting to sync.')).toBeTruthy();
    mockQueued = 3;
    rerender(
      <SafeAreaProvider initialMetrics={metrics}>
        <SettingsScreen />
      </SafeAreaProvider>,
    );
    expect(screen.getByText('3 changes waiting to sync.')).toBeTruthy();
  });

  it('lists catalog tiers and active source releases', () => {
    mockCatalog = [{ quality_tier: 'unknown_tier', n: 7 }];
    mockReleases = [
      { provider: 'usda', dataset: 'foundation', version: '2024-04' },
      { provider: 'off', dataset: null, version: null },
    ];
    render(<SettingsScreen />);
    expect(screen.getByText('unknown_tier')).toBeTruthy();
    expect(screen.getByText('7')).toBeTruthy();
    expect(screen.getByText('USDA · foundation · 2024-04')).toBeTruthy();
    expect(screen.getByText('OFF · catalog · unversioned')).toBeTruthy();
  });

  it('shares the export with the bearer token', async () => {
    mockSession = signedIn;
    fetchMock.mockResolvedValue({ ok: true, text: async () => '{"foods":[]}' });
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    render(<SettingsScreen />);
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Export everything' }));
    });
    expect(fetchMock).toHaveBeenCalledWith('https://api.test/v1/me/export', {
      headers: { authorization: 'Bearer tok' },
      signal: expect.anything(),
    });
    expect(share).toHaveBeenCalledWith({ message: '{"foods":[]}', title: 'Nutrition Tracker export' });
    expect(screen.getByRole('button', { name: 'Export everything' })).toBeTruthy();
  });

  it('ignores Export and Delete taps while a request is in flight', async () => {
    mockSession = signedIn;
    fetchMock.mockReturnValue(new Promise(() => {}));
    render(<SettingsScreen />);
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Export everything' }));
    });
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Preparing…' }));
      fireEvent.press(screen.getByRole('button', { name: 'Delete account' }));
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('asks to sign in when there is no access token, and reports a failed export', async () => {
    mockSession = signedIn;
    mockGetAccessToken.mockResolvedValueOnce(null);
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    render(<SettingsScreen />);
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Export everything' }));
    });
    expect(alertSpy).toHaveBeenCalledWith('Sign in first', expect.any(String));
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValue({ ok: false });
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Export everything' }));
    });
    expect(alertSpy).toHaveBeenCalledWith('Export failed', expect.any(String));
    expect(share).not.toHaveBeenCalled();
  });

  it('asks for a fresh sign-in when the export is rejected with 401', async () => {
    mockSession = signedIn;
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    fetchMock.mockResolvedValue({ ok: false, status: 401 });
    render(<SettingsScreen />);
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Export everything' }));
    });
    expect(alertSpy).toHaveBeenCalledWith('Sign in again', expect.any(String));
    expect(share).not.toHaveBeenCalled();
  });

  it('reports a failed export when the request throws, e.g. offline, and re-enables the button', async () => {
    mockSession = signedIn;
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    fetchMock.mockRejectedValue(new Error('Network request failed'));
    render(<SettingsScreen />);
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Export everything' }));
    });
    expect(alertSpy).toHaveBeenCalledWith('Export failed', 'Check your connection and try again.');
    expect(share).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Export everything' })).toBeTruthy();
  });

  it('gives up on a stalled export after 60 seconds and re-enables the button', async () => {
    mockSession = signedIn;
    jest.useFakeTimers();
    try {
      fetchMock.mockImplementation(
        (_url: string, init: { signal: AbortSignal }) =>
          new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted')))),
      );
      render(<SettingsScreen />);
      await act(async () => {
        fireEvent.press(screen.getByRole('button', { name: 'Export everything' }));
      });
      expect(screen.getByRole('button', { name: 'Preparing…' })).toBeTruthy();
      await act(async () => {
        jest.advanceTimersByTime(60_000);
      });
      expect(alertSpy).toHaveBeenCalledWith('Export failed', 'Check your connection and try again.');
      expect(screen.getByRole('button', { name: 'Export everything' })).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  describe('delete account', () => {
    async function confirmDelete() {
      render(<SettingsScreen />);
      fireEvent.press(screen.getByRole('button', { name: 'Delete account' }));
      const buttons = alertSpy.mock.calls[0]![2] as { text: string; onPress?: () => void }[];
      expect(alertSpy.mock.calls[0]![0]).toBe('Delete your account?');
      expect(buttons.map((b) => b.text)).toEqual(['Keep it', 'Delete']);
      alertSpy.mockClear();
      await act(async () => {
        buttons[1]!.onPress!();
      });
    }

    beforeEach(() => {
      mockSession = signedIn;
    });

    it('deletes on the server, then signs out', async () => {
      fetchMock.mockResolvedValue({ ok: true, status: 204 });
      await confirmDelete();
      expect(fetchMock).toHaveBeenCalledWith('https://api.test/v1/me', {
        method: 'DELETE',
        headers: { authorization: 'Bearer tok' },
        signal: expect.anything(),
      });
      expect(mockSignOut).toHaveBeenCalled();
      expect(alertSpy).toHaveBeenCalledWith('Account deleted', expect.any(String));
    });

    it('gives up on a stalled delete after 30 seconds and says it may not have gone through', async () => {
      jest.useFakeTimers();
      try {
        fetchMock.mockImplementation(
          (_url: string, init: { signal: AbortSignal }) =>
            new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted')))),
        );
        await confirmDelete();
        expect(screen.getByRole('button', { name: 'Deleting…' })).toBeTruthy();
        await act(async () => {
          jest.advanceTimersByTime(30_000);
        });
        expect(alertSpy).toHaveBeenCalledWith('No answer from the server', expect.stringContaining('may or may not'));
        expect(mockSignOut).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: 'Delete account' })).toBeTruthy();
      } finally {
        jest.useRealTimers();
      }
    });

    it('asks for a fresh sign-in on 401 and stays signed in', async () => {
      fetchMock.mockResolvedValue({ ok: false, status: 401 });
      await confirmDelete();
      expect(alertSpy).toHaveBeenCalledWith('Sign in again', expect.any(String));
      expect(mockSignOut).not.toHaveBeenCalled();
    });

    it('asks for a fresh sign-in when there is no access token, without calling the server', async () => {
      mockGetAccessToken.mockResolvedValueOnce(null);
      await confirmDelete();
      expect(alertSpy).toHaveBeenCalledWith('Sign in again', expect.any(String));
      expect(fetchMock).not.toHaveBeenCalled();
      expect(mockSignOut).not.toHaveBeenCalled();
    });

    it('reports other failures without signing out', async () => {
      fetchMock.mockResolvedValue({ ok: false, status: 500 });
      await confirmDelete();
      expect(alertSpy).toHaveBeenCalledWith('Could not delete', expect.any(String));
      expect(mockSignOut).not.toHaveBeenCalled();
    });

    it('reports a thrown network error without signing out', async () => {
      fetchMock.mockRejectedValue(new Error('offline'));
      await confirmDelete();
      expect(alertSpy).toHaveBeenCalledWith('Could not delete', expect.any(String));
      expect(mockSignOut).not.toHaveBeenCalled();
    });
  });
});
