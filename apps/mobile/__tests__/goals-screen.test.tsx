/**
 * Goals screen: defaults when no goals exist, the % -> grams explanation, the
 * 100% warning, and the saved payload (absolute vs percentage macros, water).
 */
import { fireEvent, render as rtlRender, screen } from '@testing-library/react-native';
import { ValidationError } from '@nt/db';
import { SafeAreaProvider } from 'react-native-safe-area-context';

const mockSaveGoals = jest.fn();
const mockBack = jest.fn();
let mockCurrent: unknown = null;

jest.mock('@/db/provider', () => ({
  useDb: () => ({ marker: 'db' }),
  useDbQuery: (query: (db: unknown) => unknown) => query({ marker: 'db' }),
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ back: mockBack }) }));
jest.mock('@nt/db', () => ({
  ...jest.requireActual('@nt/db'),
  goals: {
    goalsForDate: () => mockCurrent,
    saveGoals: (...args: unknown[]) => mockSaveGoals(...args),
  },
}));

import GoalsScreen from '../app/goals';

const metrics = {
  frame: { x: 0, y: 0, width: 393, height: 852 },
  insets: { top: 59, left: 0, right: 0, bottom: 34 },
};

function render(ui: React.ReactElement) {
  return rtlRender(<SafeAreaProvider initialMetrics={metrics}>{ui}</SafeAreaProvider>);
}

type Saved = { waterTargetMl: number | null; targets: { nutrientCode: string; value: string | null; basis: string }[] };
const saved = () => mockSaveGoals.mock.calls[0]![1] as Saved;

describe('GoalsScreen', () => {
  beforeEach(() => {
    mockSaveGoals.mockClear();
    mockBack.mockClear();
    mockCurrent = null;
  });

  it('saves the defaults as percentage macros and returns', () => {
    render(<GoalsScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Save goals' }));
    const { targets, waterTargetMl } = saved();
    expect(waterTargetMl).toBe(2500);
    expect(targets.find((t) => t.nutrientCode === 'energy_kcal')!.value).toBe('2100');
    for (const code of ['protein_g', 'carb_g', 'fat_g']) {
      expect(targets.find((t) => t.nutrientCode === code)!.basis).toBe('pct_energy');
    }
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('shows the gram equivalent of a percentage macro', () => {
    render(<GoalsScreen />);
    expect(screen.getByText('≈ 131 g at 4 cal per gram')).toBeTruthy();
    expect(screen.getByText('≈ 236 g at 4 cal per gram')).toBeTruthy();
    expect(screen.getByText('≈ 70 g at 9 cal per gram')).toBeTruthy();
  });

  it('warns when percentages do not add up to 100 and clears once they do', () => {
    render(<GoalsScreen />);
    expect(screen.queryByText(/Percentages add up to/)).toBeNull();
    fireEvent.changeText(screen.getByLabelText('Protein'), '30');
    expect(screen.getByText('Percentages add up to 105%, not 100%.')).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText('Protein'), '25');
    expect(screen.queryByText(/Percentages add up to/)).toBeNull();
  });

  it('switches macros to grams, hiding the warning and gram hints', () => {
    render(<GoalsScreen />);
    fireEvent.changeText(screen.getByLabelText('Protein'), '60');
    fireEvent.press(screen.getByRole('radio', { name: 'grams' }));
    expect(screen.queryByText(/Percentages add up to/)).toBeNull();
    expect(screen.queryByText(/cal per gram/)).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Save goals' }));
    const protein = saved().targets.find((t) => t.nutrientCode === 'protein_g')!;
    expect(protein).toMatchObject({ value: '60', basis: 'absolute' });
  });

  it('saves fiber as a minimum and sodium as a maximum, and omits them when blank', () => {
    render(<GoalsScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Save goals' }));
    const full = saved().targets as unknown as { nutrientCode: string; kind: string; value: string | null; valueLow: string | null; valueHigh: string | null }[];
    expect(full.find((t) => t.nutrientCode === 'fiber_g')).toMatchObject({ kind: 'min', value: null, valueLow: '30', valueHigh: null });
    expect(full.find((t) => t.nutrientCode === 'sodium_mg')).toMatchObject({ kind: 'max', value: null, valueLow: null, valueHigh: '2300' });
    mockSaveGoals.mockClear();
    fireEvent.changeText(screen.getByLabelText('Fiber, at least'), '');
    fireEvent.changeText(screen.getByLabelText('Sodium, at most'), '');
    fireEvent.press(screen.getByRole('button', { name: 'Save goals' }));
    const codes = saved().targets.map((t) => t.nutrientCode);
    expect(codes).not.toContain('fiber_g');
    expect(codes).not.toContain('sodium_mg');
  });

  it('saves a null water target when the amount is blank', () => {
    render(<GoalsScreen />);
    fireEvent.changeText(screen.getByLabelText('Water target'), '');
    fireEvent.press(screen.getByRole('button', { name: 'Save goals' }));
    expect(saved().waterTargetMl).toBeNull();
  });

  it('blocks saving a half-typed decimal without crashing', () => {
    render(<GoalsScreen />);
    fireEvent.changeText(screen.getByLabelText('Protein'), '.');
    fireEvent.changeText(screen.getByLabelText('Energy target'), '.');
    fireEvent.press(screen.getByRole('button', { name: 'Save goals' }));
    expect(mockSaveGoals).not.toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('names every invalid field and explains the water rule', () => {
    render(<GoalsScreen />);
    fireEvent.changeText(screen.getByLabelText('Energy target'), '.');
    fireEvent.changeText(screen.getByLabelText('Water target'), '1.5');
    expect(screen.getByText(/Check the energy, water values/)).toBeTruthy();
    expect(screen.getByText(/water is whole mL up to/)).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Save goals' }));
    expect(mockSaveGoals).not.toHaveBeenCalled();
  });

  it('names a half-typed fiber or sodium value and uses the singular for one', () => {
    render(<GoalsScreen />);
    fireEvent.changeText(screen.getByLabelText('Fiber, at least'), '.');
    expect(screen.getByText(/Check the fiber value/)).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText('Sodium, at most'), '.');
    expect(screen.getByText(/Check the fiber, sodium values/)).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Save goals' }));
    expect(mockSaveGoals).not.toHaveBeenCalled();
  });

  it('explains a macro over 100% of energy and stays on the screen', () => {
    mockSaveGoals.mockImplementationOnce(() => {
      throw new ValidationError('targets', 'macros exceed 100 percent of energy');
    });
    render(<GoalsScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Save goals' }));
    expect(screen.getByText('A macro cannot be more than 100% of energy.')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('rejects a water target of zero or above the maximum', () => {
    render(<GoalsScreen />);
    for (const bad of ['0', '20001']) {
      fireEvent.changeText(screen.getByLabelText('Water target'), bad);
      expect(screen.getByText(/water is whole mL up to/)).toBeTruthy();
      fireEvent.press(screen.getByRole('button', { name: 'Save goals' }));
    }
    fireEvent.changeText(screen.getByLabelText('Water target'), '20000');
    expect(screen.queryByText(/water is whole mL up to/)).toBeNull();
    expect(mockSaveGoals).not.toHaveBeenCalled();
  });

  it('seeds from the saved goals and leaves a goal the saved profile omitted blank', () => {
    mockCurrent = {
      waterTargetMl: null,
      targets: [
        { nutrientCode: 'energy_kcal', kind: 'target', value: '1800', valueLow: null, valueHigh: null, basis: 'absolute' },
        { nutrientCode: 'protein_g', kind: 'target', value: '120', valueLow: null, valueHigh: null, basis: 'absolute' },
        { nutrientCode: 'sodium_mg', kind: 'max', value: null, valueLow: null, valueHigh: '1500', basis: 'absolute' },
      ],
    };
    render(<GoalsScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Save goals' }));
    const { targets, waterTargetMl } = saved();
    expect(waterTargetMl).toBeNull();
    expect(targets.map((t) => [t.nutrientCode, t.value, t.basis])).toEqual([
      ['energy_kcal', '1800', 'absolute'],
      ['protein_g', '120', 'absolute'],
      ['sodium_mg', null, 'absolute'],
    ]);
  });

  it('seeds the water target from the saved goals and saves it unchanged', () => {
    mockCurrent = { waterTargetMl: 1800, targets: [] };
    render(<GoalsScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Save goals' }));
    expect(saved().waterTargetMl).toBe(1800);
  });

  it('does not hide an unexpected save failure behind the validation message', () => {
    mockSaveGoals.mockImplementationOnce(() => {
      throw new Error('disk full');
    });
    render(<GoalsScreen />);
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      expect(() => fireEvent.press(screen.getByRole('button', { name: 'Save goals' }))).toThrow('disk full');
    } finally {
      spy.mockRestore();
    }
    expect(screen.queryByText('Check those numbers.')).toBeNull();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('shows no percentage warning and saves no macros when every macro is blank', () => {
    render(<GoalsScreen />);
    for (const label of ['Protein', 'Carbs', 'Fat']) fireEvent.changeText(screen.getByLabelText(label), '');
    expect(screen.queryByText(/Percentages add up to/)).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Save goals' }));
    const codes = saved().targets.map((t) => t.nutrientCode);
    expect(codes).not.toContain('protein_g');
    expect(codes).not.toContain('carb_g');
    expect(codes).not.toContain('fat_g');
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('shows a generic message for any other validation failure', () => {
    mockSaveGoals.mockImplementationOnce(() => {
      throw new ValidationError('water', 'is out of range');
    });
    render(<GoalsScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Save goals' }));
    expect(screen.getByText('Check those numbers.')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
  });
});
