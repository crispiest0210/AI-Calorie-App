/**
 * Barcode scan screen: a camera flow always has a non-camera way through it,
 * lookup failures say what to do next, and a found product is cached locally
 * before heading to the amount screen.
 */
import { act, fireEvent, render as rtlRender, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

const mockReplace = jest.fn();
const mockRequestPermission = jest.fn();
const mockGetAccessToken = jest.fn();
const mockFoodDetail = jest.fn();
const mockCreateCustomFood = jest.fn();
let mockAccountsEnabled = true;
let mockPermission: { granted: boolean } | null = { granted: false };
let mockUserRelease: string | null = 'release-1';
let mockTorch: boolean | undefined;
let mockOnScanned: ((event: { data: string }) => void) | undefined;
const mockFetch = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace }),
  useLocalSearchParams: () => ({ mealSlot: 'lunch', date: '2026-03-04' }),
}));
jest.mock('expo-camera', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    CameraView: (props: { onBarcodeScanned: (event: { data: string }) => void; enableTorch?: boolean }) => {
      mockTorch = props.enableTorch;
      mockOnScanned = props.onBarcodeScanned;
      return <View testID="camera" />;
    },
    useCameraPermissions: () => [mockPermission, mockRequestPermission],
  };
});
jest.mock('@/db/provider', () => ({
  useDb: () => ({ marker: 'db' }),
  useDbQuery: () => mockUserRelease,
}));
jest.mock('@/auth/provider', () => ({ useSession: () => ({ getAccessToken: mockGetAccessToken }) }));
jest.mock('@/config', () => ({
  config: { apiBaseUrl: 'https://api.test' },
  get accountsEnabled() {
    return mockAccountsEnabled;
  },
}));
jest.mock('@/hooks/useHaptics', () => ({ successFeedback: jest.fn() }));
jest.mock('@nt/db', () => ({
  foods: {
    activeSourceRelease: jest.fn(),
    foodDetail: (...args: unknown[]) => mockFoodDetail(...args),
    createCustomFood: (...args: unknown[]) => mockCreateCustomFood(...args),
  },
}));

import ScanScreen from '../app/scan';

const metrics = {
  frame: { x: 0, y: 0, width: 393, height: 852 },
  insets: { top: 59, left: 0, right: 0, bottom: 34 },
};

function render() {
  return rtlRender(
    <SafeAreaProvider initialMetrics={metrics}>
      <ScanScreen />
    </SafeAreaProvider>,
  );
}

const food = {
  id: 'food-1',
  name: 'Oat Bar',
  brand: 'Acme',
  gtin: '12345678',
  qualityTier: 'branded',
  densityGPerMl: null,
  source: { sourceRef: null },
  nutrientsPer100g: { energy_kcal: '400' },
  portions: [{ label: '1 bar', gramWeight: '40', source: 'label' }],
};

describe('ScanScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAccountsEnabled = true;
    mockPermission = { granted: true };
    mockUserRelease = 'release-1';
    mockOnScanned = undefined;
    mockGetAccessToken.mockResolvedValue('token');
    mockFoodDetail.mockReturnValue(null);
    globalThis.fetch = mockFetch as unknown as typeof fetch;
  });

  it('toggles the torch from a button that says what it will do', () => {
    mockPermission = { granted: true };
    render();
    expect(mockTorch).toBe(false);
    fireEvent.press(screen.getByRole('button', { name: 'Turn torch on' }));
    expect(mockTorch).toBe(true);
    fireEvent.press(screen.getByRole('button', { name: 'Turn torch off' }));
    expect(mockTorch).toBe(false);
  });

  it('sends the camera screen to the label route from its own button', () => {
    render();
    fireEvent.press(screen.getByRole('button', { name: 'Add from label instead' }));
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/custom-food',
      params: { mealSlot: 'lunch', date: '2026-03-04' },
    });
  });

  it('offers the label route when accounts are not configured', () => {
    mockAccountsEnabled = false;
    render();
    expect(screen.getByText('Barcode lookup needs an account')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Add from label' }));
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/custom-food',
      params: { mealSlot: 'lunch', date: '2026-03-04' },
    });
  });

  it('renders nothing while the permission state is unknown', () => {
    mockPermission = null;
    render();
    expect(screen.queryByTestId('camera')).toBeNull();
    expect(screen.queryByText('Camera access')).toBeNull();
  });

  it('keeps manual entry available without camera permission and strips non-digits', () => {
    mockPermission = { granted: false };
    render();
    fireEvent.press(screen.getByRole('button', { name: 'Allow camera' }));
    expect(mockRequestPermission).toHaveBeenCalledTimes(1);

    const lookup = () => screen.getByRole('button', { name: 'Look it up' });
    fireEvent.changeText(screen.getByLabelText('Or type the barcode number'), '12-34 567');
    expect(screen.getByLabelText('Or type the barcode number').props.value).toBe('1234567');
    expect(lookup().props.accessibilityState?.disabled).toBe(true);
    expect(screen.getByText('Barcodes have at least 8 digits (7 so far).')).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText('Or type the barcode number'), '12345678');
    expect(lookup().props.accessibilityState?.disabled).toBeFalsy();
    expect(screen.queryByText(/Barcodes have at least 8 digits/)).toBeNull();
  });

  it('looks up a typed barcode from the camera screen too', async () => {
    mockFetch.mockResolvedValueOnce({ status: 404, ok: false });
    render();
    fireEvent.changeText(screen.getByLabelText('Or type the barcode number'), '12345678');
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Look it up' })));
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/No product for that barcode/)).toBeTruthy();
  });

  it('shows the lookup result for a typed barcode when the camera is not allowed', async () => {
    mockPermission = { granted: false };
    mockFetch.mockResolvedValueOnce({ status: 404, ok: false });
    render();
    fireEvent.changeText(screen.getByLabelText('Or type the barcode number'), '12345678');
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Look it up' })));
    expect(screen.getByText(/No product for that barcode/)).toBeTruthy();
  });

  it('asks for sign-in when there is no access token, without calling the API', async () => {
    mockGetAccessToken.mockResolvedValue(null);
    render();
    await act(async () => mockOnScanned?.({ data: '12345678' }));
    expect(screen.getByText(/Sign in to look up barcodes/)).toBeTruthy();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('explains an unknown barcode (404) and a failed lookup', async () => {
    render();
    mockFetch.mockResolvedValueOnce({ status: 404, ok: false });
    await act(async () => mockOnScanned?.({ data: '12345678' }));
    expect(screen.getByText(/No product for that barcode/)).toBeTruthy();

    mockFetch.mockResolvedValueOnce({ status: 500, ok: false });
    await act(async () => mockOnScanned?.({ data: '87654321' }));
    expect(screen.getByText(/Lookup failed/)).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('asks for a fresh sign-in when the lookup is rejected with 401', async () => {
    render();
    mockFetch.mockResolvedValueOnce({ status: 401, ok: false });
    await act(async () => mockOnScanned?.({ data: '12345678' }));
    expect(screen.getByText(/session has expired/)).toBeTruthy();
    expect(screen.queryByText(/Lookup failed/)).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('says to wait when the lookup is rate limited (429), not to check the connection', async () => {
    render();
    mockFetch.mockResolvedValueOnce({ status: 429, ok: false });
    await act(async () => mockOnScanned?.({ data: '12345678' }));
    expect(screen.getByText(/Too many lookups/)).toBeTruthy();
    expect(screen.queryByText(/Check your connection/)).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('reports a failed lookup when the request itself throws (offline)', async () => {
    render();
    mockFetch.mockRejectedValueOnce(new TypeError('Network request failed'));
    await act(async () => mockOnScanned?.({ data: '12345678' }));
    expect(screen.getByText(/Lookup failed/)).toBeTruthy();
    expect(screen.queryByText(/Looking it up/)).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();

    // The scanner is released, so a retry works once the cool-down has passed.
    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now + 5000);
    mockFetch.mockResolvedValueOnce({ status: 404, ok: false });
    await act(async () => mockOnScanned?.({ data: '12345678' }));
    expect(screen.getByText(/No product for that barcode/)).toBeTruthy();
    jest.restoreAllMocks();
  });

  it('gives up on a stalled lookup after 15 seconds and frees the scanner', async () => {
    jest.useFakeTimers();
    try {
      mockFetch.mockImplementationOnce(
        (_url: string, init: { signal: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            init.signal.addEventListener('abort', () => reject(new Error('aborted')));
          }),
      );
      render();
      await act(async () => mockOnScanned?.({ data: '12345678' }));
      expect(screen.getByText(/Looking it up/)).toBeTruthy();
      await act(async () => {
        jest.advanceTimersByTime(15_000);
      });
      expect(screen.getByText(/Lookup failed/)).toBeTruthy();
      expect(screen.queryByText(/Looking it up/)).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not hammer the API when the same code stays in view after a failed lookup', async () => {
    mockFetch.mockResolvedValue({ status: 500, ok: false });
    render();
    await act(async () => mockOnScanned?.({ data: '12345678' }));
    await act(async () => mockOnScanned?.({ data: '12345678' }));
    await act(async () => mockOnScanned?.({ data: '12345678' }));
    expect(mockFetch).toHaveBeenCalledTimes(1);
    // A different code is not held back.
    await act(async () => mockOnScanned?.({ data: '87654321' }));
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('does not cache a product while the catalog is still loading', async () => {
    mockUserRelease = null;
    mockFetch.mockResolvedValue({ status: 200, ok: true, json: async () => food });
    render();
    await act(async () => mockOnScanned?.({ data: '12345678' }));
    expect(screen.getByText(/catalog is still loading/)).toBeTruthy();
    expect(mockCreateCustomFood).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('caches a found product locally, then opens the amount screen', async () => {
    mockFetch.mockResolvedValue({ status: 200, ok: true, json: async () => food });
    render();
    await act(async () => mockOnScanned?.({ data: '12345678' }));
    expect(mockFetch).toHaveBeenCalledWith('https://api.test/v1/foods/barcode/12345678', {
      headers: { authorization: 'Bearer token' },
      signal: expect.any(AbortSignal),
    });
    expect(mockCreateCustomFood).toHaveBeenCalledTimes(1);
    const [, input, options] = mockCreateCustomFood.mock.calls[0]!;
    expect(input).toMatchObject({ name: 'Oat Bar', gtin: '12345678', sourceRef: '12345678' });
    expect(input.nutrients).toEqual([{ code: 'energy_kcal', amountPer100g: '400', derivation: 'reported' }]);
    expect(options).toEqual({ id: 'food-1', sourceReleaseId: 'release-1', synced: false });
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/amount',
      params: { foodId: 'food-1', mealSlot: 'lunch', date: '2026-03-04' },
    });
  });

  it('skips caching a food that is already stored locally', async () => {
    mockFoodDetail.mockReturnValue({ id: 'food-1' });
    mockFetch.mockResolvedValue({ status: 200, ok: true, json: async () => food });
    render();
    await act(async () => mockOnScanned?.({ data: '12345678' }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledTimes(1));
    expect(mockCreateCustomFood).not.toHaveBeenCalled();
  });

  it('ignores a second scan while a lookup is in flight', async () => {
    let finish: (value: unknown) => void = () => {};
    mockFetch.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    render();
    await act(async () => {
      mockOnScanned?.({ data: '12345678' });
      mockOnScanned?.({ data: '12345678' });
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    await act(async () => finish({ status: 404, ok: false }));
  });

  it('does not look an unknown camera code up again, but does for a different one', async () => {
    mockFetch.mockResolvedValue({ status: 404, ok: false });
    render();
    await act(async () => mockOnScanned?.({ data: '12345678' }));
    await act(async () => mockOnScanned?.({ data: '12345678' }));
    expect(mockFetch).toHaveBeenCalledTimes(1);
    await act(async () => mockOnScanned?.({ data: '87654321' }));
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
});
