/**
 * Log sheet: tab contents, the one-tap re-log of a recent, falling back to the
 * amount screen when there is no previous amount, long-press to choose an
 * amount, and picking an ingredient for a recipe.
 */
import { act, fireEvent, render as rtlRender, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useUiStore } from '@/state/ui';

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockLogFood = jest.fn();
const mockAddIngredient = jest.fn();
let mockParams: Record<string, string> = {};
let mockLast: unknown = null;
let mockDetail: unknown = null;
let mockRecents: unknown[] = [];
let mockMine: unknown[] = [];
let mockFrequents: unknown[] = [];
let mockCategoryFoods: unknown[] = [];
let mockSearch: unknown[] = [];

jest.mock('@/db/provider', () => ({
  useDb: () => ({ marker: 'db' }),
  useDbQuery: (query: (db: unknown) => unknown) => query({ marker: 'db' }),
}));
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ push: mockPush, back: mockBack, replace: mockReplace }),
}));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success' },
}));
// FlashList measures and re-renders asynchronously; a plain list keeps the test synchronous.
jest.mock('@shopify/flash-list', () => {
  const { View } = jest.requireActual('react-native');
  return {
    FlashList: ({
      data,
      renderItem,
      ListEmptyComponent,
      keyExtractor,
      ItemSeparatorComponent,
    }: {
      data: { id: string }[];
      keyExtractor: (item: { id: string }) => string;
      ItemSeparatorComponent: () => React.ReactElement;
      renderItem: (info: { item: { id: string }; index: number }) => React.ReactNode;
      ListEmptyComponent: React.ReactNode;
    }) => (
      <View>
        {data.length === 0 ? ListEmptyComponent : data.map((item, index) => (
          <View key={keyExtractor(item)}>
            {index > 0 && <View testID="separator">{ItemSeparatorComponent()}</View>}
            {renderItem({ item, index })}
          </View>
        ))}
      </View>
    ),
  };
});
jest.mock('@nt/db', () => ({
  foods: {
    MIN_SEARCH_LENGTH: 2,
    searchFoods: () => mockSearch,
    recentFoods: () => mockRecents,
    frequentFoods: () => mockFrequents,
    myFoods: () => mockMine,
    mealCategories: () => [{ category: 'Pasta', count: 1, featured: true }],
    foodsInCategory: () => mockCategoryFoods,
    lastAmountFor: () => mockLast,
    foodDetail: () => mockDetail,
  },
  entries: { logFood: (...args: unknown[]) => mockLogFood(...args) },
  recipes: { addIngredient: (...args: unknown[]) => mockAddIngredient(...args) },
}));

import LogSheet from '../app/log';

const metrics = {
  frame: { x: 0, y: 0, width: 393, height: 852 },
  insets: { top: 59, left: 0, right: 0, bottom: 34 },
};

function render(ui: React.ReactElement) {
  return rtlRender(<SafeAreaProvider initialMetrics={metrics}>{ui}</SafeAreaProvider>);
}

const oats = { id: 'food-1', name: 'Oats', brand: null, qualityTier: 'reference', energyPer100g: 380 };

describe('LogSheet', () => {
  beforeEach(() => {
    mockPush.mockClear();
    mockBack.mockClear();
    mockReplace.mockClear();
    mockLogFood.mockClear();
    mockAddIngredient.mockClear();
    mockParams = { date: '2026-03-02', mealSlot: 'dinner' };
    mockLast = null;
    mockDetail = null;
    mockRecents = [oats];
    mockMine = [];
    mockFrequents = [];
    mockCategoryFoods = [];
    mockSearch = [];
  });

  it('separates listed foods and keys each row by its id', () => {
    const rice = { id: 'food-2', name: 'Rice', brand: null, qualityTier: 'reference', energyPer100g: 130 };
    mockRecents = [oats, rice];
    render(<LogSheet />);
    expect(screen.getAllByTestId('separator')).toHaveLength(1);
    expect(screen.getByRole('button', { name: /^Rice/ })).toBeTruthy();
  });

  it('shows the empty state when the selected tab has nothing', () => {
    mockRecents = [];
    render(<LogSheet />);
    expect(screen.getByText('Nothing here yet.')).toBeTruthy();
  });

  it('shows search results after the debounce and hides the tabs', () => {
    jest.useFakeTimers();
    try {
      mockSearch = [{ id: 'food-9', name: 'Oatmeal', brand: null, qualityTier: 'reference', energyPer100g: 70 }];
      render(<LogSheet />);
      fireEvent.changeText(screen.getByLabelText('Search foods'), 'oat');
      expect(screen.queryByText(/Oatmeal/)).toBeNull();
      act(() => {
        jest.advanceTimersByTime(150);
      });
      expect(screen.getByText(/Oatmeal/)).toBeTruthy();
      expect(screen.queryByRole('radio', { name: 'Frequent' })).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('says no foods match when a search finds nothing', () => {
    jest.useFakeTimers();
    try {
      render(<LogSheet />);
      fireEvent.changeText(screen.getByLabelText('Search foods'), 'zzz');
      act(() => {
        jest.advanceTimersByTime(150);
      });
      expect(screen.getByText('No foods match that search.')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not search for a single character and keeps the tab list', () => {
    jest.useFakeTimers();
    try {
      mockSearch = [{ id: 'food-9', name: 'Oatmeal', brand: null, qualityTier: 'reference', energyPer100g: 70 }];
      render(<LogSheet />);
      fireEvent.changeText(screen.getByLabelText('Search foods'), 'o');
      act(() => {
        jest.advanceTimersByTime(150);
      });
      expect(screen.queryByText(/Oatmeal/)).toBeNull();
      expect(screen.getByText(/Oats/)).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('configures the search box for typing food names', () => {
    render(<LogSheet />);
    const box = screen.getByLabelText('Search foods');
    expect(box.props.returnKeyType).toBe('search');
    expect(box.props.autoCapitalize).toBe('none');
    expect(box.props.autoCorrect).toBe(false);
  });

  it('re-logs a recent with its last amount in one tap', () => {
    mockLast = { amountValue: '50', amountUnit: 'g', portionId: null, grams: '50' };
    mockDetail = { name: 'Oats', sourceReleaseId: 'rel-1', nutrientsPer100g: { energy_kcal: '380' } };
    render(<LogSheet />);
    fireEvent.press(screen.getByRole('button', { name: /^Oats/ }));
    expect(mockLogFood).toHaveBeenCalledWith(
      { marker: 'db' },
      expect.objectContaining({
        foodId: 'food-1',
        mealSlot: 'dinner',
        amountValue: '50',
        grams: '50',
        gramsProvenance: 'user',
      }),
    );
    expect(mockBack).toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('re-logs a portion-based amount with portion provenance', () => {
    mockLast = { amountValue: '2', amountUnit: 'portion', portionId: 'p1', grams: '80' };
    mockDetail = { name: 'Oats', sourceReleaseId: 'rel-1', nutrientsPer100g: { energy_kcal: '380' } };
    render(<LogSheet />);
    fireEvent.press(screen.getByRole('button', { name: /^Oats/ }));
    expect(mockLogFood).toHaveBeenCalledWith(
      { marker: 'db' },
      expect.objectContaining({ portionId: 'p1', gramsProvenance: 'portion' }),
    );
  });

  it('lists frequent foods without the tap-to-repeat hint that Recent shows', () => {
    const rice = { id: 'food-2', name: 'Rice', brand: null, qualityTier: 'reference', energyPer100g: 130 };
    mockFrequents = [rice];
    render(<LogSheet />);
    expect(screen.getByText('tap to repeat')).toBeTruthy();
    fireEvent.press(screen.getByRole('radio', { name: 'Frequent' }));
    expect(screen.getByRole('button', { name: /^Rice/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Oats/ })).toBeNull();
    expect(screen.queryByText('tap to repeat')).toBeNull();
  });

  it('prompts to pick a kind of meal on the empty Meals tab', () => {
    render(<LogSheet />);
    fireEvent.press(screen.getByRole('radio', { name: 'Meals' }));
    expect(screen.getByText('Pick a kind of meal above.')).toBeTruthy();
  });

  it.each([
    ['Scan', '/scan'],
    ['Photo', '/photo'],
    ['Quick add', '/quick-add'],
    ['New food', '/custom-food'],
  ])('%s carries the meal and the viewed date', (label, pathname) => {
    render(<LogSheet />);
    fireEvent.press(screen.getByRole('button', { name: new RegExp(`^${label}`) }));
    expect(mockReplace).toHaveBeenCalledWith({ pathname, params: { mealSlot: 'dinner', date: '2026-03-02' } });
  });

  it('lists a meal category when it is picked and clears the filter on a second tap', () => {
    mockCategoryFoods = [{ id: 'food-2', name: 'Lasagne', brand: null, qualityTier: 'reference', energyPer100g: 150 }];
    render(<LogSheet />);
    fireEvent.press(screen.getByRole('radio', { name: 'Meals' }));
    expect(screen.queryByText(/Lasagne/)).toBeNull();
    fireEvent.press(screen.getByRole('radio', { name: /^Pasta/ }));
    expect(screen.getByRole('radio', { name: /^Pasta/ }).props.accessibilityState.selected).toBe(true);
    expect(screen.getByText(/Lasagne/)).toBeTruthy();
    fireEvent.press(screen.getByRole('radio', { name: /^Pasta/ }));
    expect(screen.getByRole('radio', { name: /^Pasta/ }).props.accessibilityState.selected).toBe(false);
    expect(screen.queryByText(/Lasagne/)).toBeNull();
  });

  it('opens the amount screen for a recent that was never logged', () => {
    render(<LogSheet />);
    fireEvent.press(screen.getByRole('button', { name: /^Oats/ }));
    expect(mockLogFood).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/amount',
      params: { foodId: 'food-1', mealSlot: 'dinner', date: '2026-03-02' },
    });
  });

  it('re-logs at a valid time and forwards a real date when the date param is malformed', () => {
    mockParams = { date: 'not-a-date', mealSlot: 'dinner' };
    mockLast = { amountValue: '50', amountUnit: 'g', portionId: null, grams: '50' };
    mockDetail = { name: 'Oats', sourceReleaseId: 'rel-1', nutrientsPer100g: { energy_kcal: '380' } };
    render(<LogSheet />);
    fireEvent.press(screen.getByRole('button', { name: /^Oats/ }));
    const at = (mockLogFood.mock.calls[0]![1] as { at: Date }).at;
    expect(Number.isNaN(at.getTime())).toBe(false);

    mockLogFood.mockClear();
    mockLast = null;
    fireEvent.press(screen.getByRole('button', { name: /^Oats/ }));
    const forwarded = (mockPush.mock.calls[0]![0] as { params: { date: string } }).params.date;
    expect(forwarded).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('opens the amount screen for a tapped own food even when it was logged before', () => {
    mockMine = [{ ...oats, id: 'mine-1', name: 'Grandma stew' }];
    mockLast = { amountValue: '200', amountUnit: 'g', portionId: null, grams: '200' };
    mockDetail = { name: 'Grandma stew', sourceReleaseId: 'r1', nutrientsPer100g: {} };
    render(<LogSheet />);
    fireEvent.press(screen.getByRole('radio', { name: 'My foods' }));
    fireEvent.press(screen.getByRole('button', { name: /^Grandma stew/ }));
    expect(mockLogFood).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/amount',
      params: { foodId: 'mine-1', mealSlot: 'dinner', date: '2026-03-02' },
    });
  });

  it('opens the amount screen when a last amount exists but the food detail is gone', () => {
    mockLast = { amountValue: '50', amountUnit: 'g', portionId: null, grams: '50' };
    mockDetail = null;
    render(<LogSheet />);
    fireEvent.press(screen.getByRole('button', { name: /^Oats/ }));
    expect(mockLogFood).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/amount',
      params: { foodId: 'food-1', mealSlot: 'dinner', date: '2026-03-02' },
    });
  });

  it('opens the amount screen when the last amount has no grams', () => {
    mockLast = { amountValue: '1', amountUnit: 'serving', portionId: 'p1', grams: null };
    mockDetail = { name: 'Oats', sourceReleaseId: 'rel-1', nutrientsPer100g: { energy_kcal: '380' } };
    render(<LogSheet />);
    fireEvent.press(screen.getByRole('button', { name: /^Oats/ }));
    expect(mockLogFood).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/amount' }));
  });

  it('opens the amount screen on long press even when a last amount exists', () => {
    mockLast = { amountValue: '50', amountUnit: 'g', portionId: null, grams: '50' };
    render(<LogSheet />);
    fireEvent(screen.getByRole('button', { name: /^Oats/ }), 'longPress');
    expect(mockLogFood).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/amount' }));
  });

  it('adds a 100 g ingredient to the recipe being edited', () => {
    mockParams = { pickFor: 'recipe-9' };
    render(<LogSheet />);
    expect(screen.queryByText('Scan')).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: /^Oats/ }));
    expect(mockAddIngredient).toHaveBeenCalledWith({ marker: 'db' }, 'recipe-9', 'food-1', '100');
    expect(mockBack).toHaveBeenCalled();
    expect(mockLogFood).not.toHaveBeenCalled();
  });

  it('hands the picked food back to the photo review instead of touching a recipe', () => {
    mockParams = { pickFor: 'photo', itemId: 'i1' };
    useUiStore.getState().setPhotoPick(null);
    render(<LogSheet />);
    fireEvent.press(screen.getByRole('button', { name: /^Oats/ }));
    expect(useUiStore.getState().photoPick).toEqual({ itemId: 'i1', foodId: 'food-1' });
    expect(mockAddIngredient).not.toHaveBeenCalled();
    expect(mockLogFood).not.toHaveBeenCalled();
    expect(mockBack).toHaveBeenCalled();
    useUiStore.getState().setPhotoPick(null);
  });
});
