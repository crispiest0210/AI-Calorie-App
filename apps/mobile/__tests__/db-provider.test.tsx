/**
 * First launch seeds the local database from the bundled catalog, and the hooks
 * refuse to run without a provider. A failed copy has to surface as an error
 * rather than leave the app on the loading fallback forever.
 */
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

const mockState = { targetExists: false, partialExists: false, localUri: 'file:///bundle/catalog.sqlite' as string | null, downloadError: undefined as unknown };
let mockChangeListener: ((event: { databaseFilePath?: string }) => void) | null = null;
const mockCopy = jest.fn();
const mockMove = jest.fn();
const mockDelete = jest.fn();
const mockCreateDirectory = jest.fn();
const mockCloseSync = jest.fn();

jest.mock('expo-sqlite', () => ({
  openDatabaseSync: () => ({ execSync: jest.fn(), getAllSync: jest.fn(() => []), closeSync: mockCloseSync }),
  addDatabaseChangeListener: (listener: (event: { databaseFilePath?: string }) => void) => {
    mockChangeListener = listener;
    return { remove: jest.fn() };
  },
}));

jest.mock('expo-asset', () => ({
  Asset: { fromModule: () => ({ downloadAsync: jest.fn(() => (mockState.downloadError === undefined ? Promise.resolve() : Promise.reject(mockState.downloadError))), get localUri() { return mockState.localUri; } }) },
}));

jest.mock('expo-file-system', () => ({
  Paths: { document: 'file:///documents' },
  Directory: class {
    exists = false;
    create(options: unknown) {
      mockCreateDirectory(options);
    }
  },
  File: class {
    name?: string;
    constructor(_parent: unknown, name?: string) {
      this.name = name;
    }
    get exists() {
      // A leftover `.partial` exists only when a test says a cut-short copy was left behind.
      return this.name === 'nutrition.db' ? mockState.targetExists : this.name === 'nutrition.db.partial' && mockState.partialExists;
    }
    copy(target: { name?: string }) {
      mockCopy(target.name);
    }
    delete() {
      mockDelete(this.name);
    }
    move(target: { name?: string }) {
      mockMove(this.name, target.name);
    }
  },
}));

// Jest has no transformer for the bundled .sqlite asset; the provider only passes it to Asset.
jest.mock('../assets/catalog.sqlite', () => 1, { virtual: true });

jest.mock('drizzle-orm/expo-sqlite', () => ({ drizzle: () => ({ marker: 'db' }) }));

jest.mock('@nt/db', () => ({
  applyPragmas: jest.fn(),
  runMigrations: jest.fn(),
  schema: {},
  water: { ensureDefaultPresets: jest.fn() },
}));

import { runMigrations } from '@nt/db';
import { DatabaseProvider, useDb, useDbQuery } from '@/db/provider';

function Probe() {
  const db = useDb();
  return <Text testID="db">{(db as unknown as { marker: string }).marker}</Text>;
}

function renderProvider() {
  return render(
    <DatabaseProvider fallback={<Text>loading</Text>}>
      <Probe />
    </DatabaseProvider>,
  );
}

describe('DatabaseProvider first launch', () => {
  beforeEach(() => {
    mockState.targetExists = false;
    mockState.partialExists = false;
    mockDelete.mockClear();
    mockState.localUri = 'file:///bundle/catalog.sqlite';
    mockCopy.mockClear();
    mockMove.mockClear();
    mockCreateDirectory.mockClear();
  });

  it('shows the fallback, then copies the bundled catalog into a new SQLite directory', async () => {
    renderProvider();
    expect(screen.getByText('loading')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('db')).toHaveTextContent('db'));
    expect(mockCreateDirectory).toHaveBeenCalledWith({ intermediates: true });
    // The catalog lands under a temporary name and is renamed only once complete.
    expect(mockCopy).toHaveBeenCalledWith('nutrition.db.partial');
    expect(mockMove).toHaveBeenCalledWith('nutrition.db.partial', 'nutrition.db');
  });

  it('discards a leftover partial copy before copying again', async () => {
    mockState.partialExists = true;
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('db')).toBeTruthy());
    expect(mockDelete).toHaveBeenCalledWith('nutrition.db.partial');
    expect(mockMove).toHaveBeenCalledWith('nutrition.db.partial', 'nutrition.db');
  });

  it('does not touch the partial file when there is none', async () => {
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('db')).toBeTruthy());
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('does not overwrite an existing database file', async () => {
    mockState.targetExists = true;
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('db')).toBeTruthy());
    expect(mockCopy).not.toHaveBeenCalled();
  });

  it('surfaces a missing bundled catalog file as an error instead of loading forever', async () => {
    mockState.localUri = null;
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    class Boundary extends React.Component<{ children: React.ReactNode }, { message: string | null }> {
      state = { message: null as string | null };
      static getDerivedStateFromError(error: Error) {
        return { message: error.message };
      }
      render() {
        return this.state.message === null ? this.props.children : <Text testID="error">{this.state.message}</Text>;
      }
    }
    render(
      <Boundary>
        <DatabaseProvider fallback={<Text>loading</Text>}>
          <Probe />
        </DatabaseProvider>
      </Boundary>,
    );
    await waitFor(() => expect(screen.getByTestId('error')).toHaveTextContent('bundled catalog asset is missing'));
    expect(mockCopy).not.toHaveBeenCalled();
    jest.restoreAllMocks();
  });
});

describe('DatabaseProvider raw adapter', () => {
  it('hands the migration runner working execute and select functions', async () => {
    mockState.targetExists = true;
    mockState.localUri = 'file:///bundle/catalog.sqlite';
    let seen: { execute: (sql: string) => void; select: (sql: string) => unknown[] } | undefined;
    (runMigrations as jest.Mock).mockImplementationOnce((raw) => {
      seen = raw;
      raw.execute('select 1');
      expect(raw.select('select 1')).toEqual([]);
    });
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('db')).toBeTruthy());
    expect(seen).toBeDefined();
  });
});

describe('DatabaseProvider open failure', () => {
  it('closes the half-opened database and shows the error fallback when a migration fails', async () => {
    mockCloseSync.mockClear();
    mockState.localUri = 'file:///bundle/catalog.sqlite';
    mockState.targetExists = false;
    (runMigrations as jest.Mock).mockImplementationOnce(() => {
      throw new Error('migration failed');
    });
    render(
      <DatabaseProvider fallback={<Text>loading</Text>} errorFallback={(error) => <Text testID="error">{error.message}</Text>}>
        <Probe />
      </DatabaseProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('error')).toHaveTextContent('migration failed'));
    expect(mockCloseSync).toHaveBeenCalledTimes(1);
  });
});

describe('DatabaseProvider unmounted before the open finishes', () => {
  beforeEach(() => {
    mockState.targetExists = false;
    mockState.localUri = 'file:///bundle/catalog.sqlite';
    mockState.downloadError = undefined;
    mockCloseSync.mockClear();
    (runMigrations as jest.Mock).mockClear();
  });

  it('does not open the database after unmount', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const view = renderProvider();
    view.unmount();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(runMigrations).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('ignores a failure that arrives after unmount', async () => {
    mockState.downloadError = new Error('late failure');
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const onError = jest.fn();
    const view = render(
      <DatabaseProvider fallback={<Text>loading</Text>} errorFallback={(error) => <Text>{onError(error.message)}</Text>}>
        <Probe />
      </DatabaseProvider>,
    );
    view.unmount();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(onError).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
    mockState.downloadError = undefined;
  });
});

describe('DatabaseProvider retry', () => {
  it('retries from the start after a failed open and then shows the children', async () => {
    mockState.localUri = null;
    mockState.targetExists = false;
    render(
      <DatabaseProvider
        fallback={<Text>loading</Text>}
        errorFallback={(error, retry) => (
          <Text testID="error" onPress={retry}>
            {error.message}
          </Text>
        )}
      >
        <Probe />
      </DatabaseProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('error')).toHaveTextContent('bundled catalog asset is missing'));
    mockState.localUri = 'file:///bundle/catalog.sqlite';
    fireEvent.press(screen.getByTestId('error'));
    await waitFor(() => expect(screen.getByTestId('db')).toHaveTextContent('db'));
  });
});

describe('database hooks outside the provider', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('useDb throws a descriptive error', () => {
    expect(() => render(<Probe />)).toThrow('useDb must be used inside DatabaseProvider');
  });

  it('useDbQuery throws a descriptive error', () => {
    function Query() {
      useDbQuery(() => 1);
      return null;
    }
    expect(() => render(<Query />)).toThrow('useDbQuery must be used inside DatabaseProvider');
  });
});

describe('DatabaseProvider change events', () => {
  beforeEach(() => {
    mockState.targetExists = true;
    mockState.localUri = 'file:///bundle/catalog.sqlite';
    mockState.downloadError = undefined;
    mockChangeListener = null;
  });

  it('re-reads on a change to its own file or an unnamed one, and ignores another database', async () => {
    const read = jest.fn(() => 1);
    function Query() {
      useDbQuery(read);
      return <Text testID="ready">ready</Text>;
    }
    render(
      <DatabaseProvider fallback={<Text>loading</Text>}>
        <Query />
      </DatabaseProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('ready')).toBeTruthy());
    expect(read).toHaveBeenCalledTimes(1);

    act(() => mockChangeListener!({ databaseFilePath: '/data/other.db' }));
    expect(read).toHaveBeenCalledTimes(1);
    act(() => mockChangeListener!({ databaseFilePath: '/data/SQLite/nutrition.db' }));
    expect(read).toHaveBeenCalledTimes(2);
    act(() => mockChangeListener!({}));
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('wraps a non-Error failure so the error fallback always gets an Error', async () => {
    mockState.targetExists = false;
    mockState.downloadError = 'disk full';
    render(
      <DatabaseProvider
        fallback={<Text>loading</Text>}
        errorFallback={(error) => <Text testID="error">{`${error instanceof Error}:${error.message}`}</Text>}
      >
        <Probe />
      </DatabaseProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('error')).toHaveTextContent('true:disk full'));
  });
});
