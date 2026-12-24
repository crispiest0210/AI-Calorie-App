/**
 * History screen: macro averages divide by days actually logged, each day is
 * read against its own goal profile, the range switch widens the window, and
 * tapping a day row opens that day.
 */
import { fireEvent, render as rtlRender, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { localDateOf } from '@nt/core';

const mockPush = jest.fn();
let mockEntries: unknown[] = [];
let mockProfiles: unknown[] = [];
let mockWater: Record<string, number> = {};

jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/db/provider', () => ({
  useDbQuery: (read: (db: unknown) => unknown) => read({ marker: 'db' }),
}));
jest.mock('@nt/db', () => ({
  entries: { entriesForRange: () => mockEntries },
  goals: { allGoalProfiles: () => mockProfiles },
  water: { waterTotalsForRange: () => mockWater },
}));

import HistoryScreen from '../app/(tabs)/history';

const metrics = {
  frame: { x: 0, y: 0, width: 393, height: 852 },
  insets: { top: 59, left: 0, right: 0, bottom: 34 },
};

function render(ui: React.ReactElement) {
  return rtlRender(<SafeAreaProvider initialMetrics={metrics}>{ui}</SafeAreaProvider>);
}

const today = localDateOf();

/** 200 g of a 400 kcal / 10 g protein per 100 g food: 800 kcal, 20 g protein. */
const oats = {
  id: 'e1',
  mealSlot: 'breakfast',
  entryKind: 'food',
  grams: '200',
  nutrientsPer100g: { energy_kcal: '400', protein_g: '10' },
  nutrientsAbsolute: null,
  localDate: today,
};

const profile = {
  id: 'g1',
  effectiveFrom: '2000-01-01',
  waterTargetMl: 2000,
  targets: [
    { nutrientCode: 'energy_kcal', kind: 'target', value: '2000', basis: 'absolute' },
    { nutrientCode: 'protein_g', kind: 'target', value: '100', basis: 'absolute' },
  ],
};

describe('HistoryScreen', () => {
  beforeEach(() => {
    mockPush.mockClear();
    mockEntries = [];
    mockProfiles = [];
    mockWater = {};
  });

  it('shows dashes and no target when nothing is logged', () => {
    render(<HistoryScreen />);
    expect(screen.getByText('0 of 7 days logged')).toBeTruthy();
    expect(screen.getAllByText('no target')).toHaveLength(3);
    expect(screen.getAllByText('nothing logged')).toHaveLength(7);
  });

  it('averages over logged days only and reads them against the profile target', () => {
    mockEntries = [oats];
    mockProfiles = [profile];
    render(<HistoryScreen />);
    expect(screen.getByLabelText('Protein: 20 g, of 100 g target')).toBeTruthy();
    expect(screen.getByText('1 of 7 days logged · water target met on 0')).toBeTruthy();
    expect(screen.getAllByText('nothing logged')).toHaveLength(6);
  });

  it('leaves a nutrient out of the average on days that did not report it', () => {
    const quickAdd = {
      ...oats,
      id: 'e2',
      entryKind: 'quick',
      grams: null,
      nutrientsPer100g: null,
      nutrientsAbsolute: { energy_kcal: '500' },
      localDate: localDateOf(new Date(Date.now() - 86_400_000)),
    };
    mockEntries = [oats, quickAdd];
    mockProfiles = [profile];
    render(<HistoryScreen />);
    expect(screen.getByLabelText('Protein: 20 g, of 100 g target')).toBeTruthy();
    expect(screen.getByText('2 of 7 days logged · water target met on 0')).toBeTruthy();
  });

  it('counts days that met the water target', () => {
    mockEntries = [oats];
    mockProfiles = [profile];
    mockWater = { [today]: 2500 };
    render(<HistoryScreen />);
    expect(screen.getByText('1 of 7 days logged · water target met on 1')).toBeTruthy();
  });

  it('widens the window to 30 days', () => {
    render(<HistoryScreen />);
    fireEvent.press(screen.getByRole('radio', { name: '30 days' }));
    expect(screen.getByText('0 of 30 days logged')).toBeTruthy();
    expect(screen.getAllByText('nothing logged')).toHaveLength(30);
  });

  it('says "Over target" on a macro average above its target, not only by colour', () => {
    mockEntries = [oats];
    mockProfiles = [{ ...profile, targets: [{ nutrientCode: 'protein_g', kind: 'target', value: '10', basis: 'absolute' }] }];
    render(<HistoryScreen />);
    expect(screen.getByLabelText('Protein: 20 g, of 10 g target, over target')).toBeTruthy();
    expect(screen.getByText('Over target')).toBeTruthy();
  });

  it('shows no "Over target" tile text when averages are within target', () => {
    mockEntries = [oats];
    mockProfiles = [profile];
    render(<HistoryScreen />);
    expect(screen.queryByText('Over target')).toBeNull();
  });

  it('announces a day over its energy target in the row label, not only by colour', () => {
    mockEntries = [oats];
    mockProfiles = [{ ...profile, targets: [{ nutrientCode: 'energy_kcal', kind: 'target', value: '500', basis: 'absolute' }] }];
    render(<HistoryScreen />);
    expect(screen.getByLabelText('Today, 800 calories, 1 entry, over target')).toBeTruthy();
  });

  it('labels a day whose entry reports no energy as "calories not recorded", not 0 calories', () => {
    mockEntries = [{ ...oats, nutrientsPer100g: { protein_g: '10' } }];
    mockProfiles = [profile];
    render(<HistoryScreen />);
    expect(screen.getByLabelText('Today, calories not recorded, 1 entry')).toBeTruthy();
    expect(screen.queryByLabelText(/Today, 0 calories/)).toBeNull();
  });

  it('labels an empty day "nothing logged" instead of 0 calories', () => {
    mockEntries = [];
    mockProfiles = [profile];
    render(<HistoryScreen />);
    expect(screen.getAllByLabelText('Today, nothing logged').length).toBeGreaterThan(0);
    expect(screen.queryByLabelText(/Today, 0 calories/)).toBeNull();
  });

  it('also says "over target" in visible text, not only by colour', () => {
    mockEntries = [oats];
    mockProfiles = [{ ...profile, targets: [{ nutrientCode: 'energy_kcal', kind: 'target', value: '500', basis: 'absolute' }] }];
    render(<HistoryScreen />);
    expect(screen.getByText(/· over target$/)).toBeTruthy();
  });

  it('shows no over-target text on a day within target', () => {
    mockEntries = [oats];
    render(<HistoryScreen />);
    expect(screen.queryByText(/over target/)).toBeNull();
  });

  it('opens the day tapped on the energy chart', () => {
    mockEntries = [oats];
    render(<HistoryScreen />);
    fireEvent.press(screen.getByLabelText('Today, 800 calories'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/day/[date]', params: { date: today } });
  });

  it('opens the tapped day', () => {
    mockEntries = [oats];
    render(<HistoryScreen />);
    fireEvent.press(screen.getByLabelText('Today, 800 calories, 1 entry'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/day/[date]', params: { date: today } });
  });
});
