/**
 * Water screen: the custom amount must be 1-5000 mL, a past date is stamped at
 * noon local time, and entries list with a labelled Remove action.
 */
import { act, fireEvent, render as rtlRender, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

const mockAddWater = jest.fn();
const mockDeleteWater = jest.fn();
const mockRestoreWater = jest.fn();
let mockParams: Record<string, string> = {};
let mockEntries: { id: string; amountMl: number; loggedAt: number }[] = [];
let mockTotal = 0;

jest.mock('@/db/provider', () => ({
  useDb: () => ({ marker: 'db' }),
  useDbQuery: (query: (db: unknown) => unknown) => query({ marker: 'db' }),
}));
jest.mock('expo-router', () => ({ useLocalSearchParams: () => mockParams }));
jest.mock('@/hooks/useHaptics', () => ({ successFeedback: jest.fn() }));
jest.mock('@nt/db', () => ({
  ...jest.requireActual('@nt/db'),
  water: {
    addWater: (...args: unknown[]) => mockAddWater(...args),
    deleteWater: (...args: unknown[]) => mockDeleteWater(...args),
    restoreWater: (...args: unknown[]) => mockRestoreWater(...args),
    waterForDate: () => mockEntries,
    waterTotalMl: () => mockTotal,
  },
}));

import { successFeedback } from '@/hooks/useHaptics';
import WaterScreen from '../app/water';

const metrics = {
  frame: { x: 0, y: 0, width: 393, height: 852 },
  insets: { top: 59, left: 0, right: 0, bottom: 34 },
};

function render(ui: React.ReactElement) {
  return rtlRender(<SafeAreaProvider initialMetrics={metrics}>{ui}</SafeAreaProvider>);
}

describe('WaterScreen', () => {
  beforeEach(() => {
    mockAddWater.mockClear();
    (successFeedback as jest.Mock).mockClear();
    mockDeleteWater.mockClear();
    mockRestoreWater.mockClear();
    mockParams = {};
    mockEntries = [];
    mockTotal = 0;
  });

  it('shows the total and an empty state', () => {
    mockTotal = 750;
    render(<WaterScreen />);
    expect(screen.getByText('750 mL today')).toBeTruthy();
    expect(screen.getByText('No water logged yet.')).toBeTruthy();
  });

  it('falls back to today when the date param is not a real date', () => {
    mockParams = { date: 'not-a-date' };
    mockTotal = 200;
    render(<WaterScreen />);
    expect(screen.getByText('200 mL today')).toBeTruthy();
    fireEvent.press(screen.getByText('Add 300 mL'));
    const stamp = mockAddWater.mock.calls[0]![2] as Date;
    expect(Number.isNaN(stamp.getTime())).toBe(false);
  });

  it('labels the total with the viewed day instead of today', () => {
    mockParams = { date: '2020-01-05' };
    mockTotal = 400;
    render(<WaterScreen />);
    expect(screen.getByText('400 mL · Sun, Jan 5')).toBeTruthy();
  });

  it('adds the default 300 mL for today', () => {
    render(<WaterScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Add 300 mL' }));
    expect(mockAddWater).toHaveBeenCalledTimes(1);
    expect(mockAddWater.mock.calls[0]![1]).toBe(300);
    expect(successFeedback).toHaveBeenCalledTimes(1);
  });

  it('disables Add when the amount is blank or above 5000 mL', () => {
    render(<WaterScreen />);
    fireEvent.changeText(screen.getByLabelText('Custom amount'), '5001');
    const button = screen.getByRole('button', { name: 'Add 0 mL' });
    expect(button.props.accessibilityState?.disabled).toBe(true);
    fireEvent.changeText(screen.getByLabelText('Custom amount'), '');
    expect(screen.getByRole('button', { name: 'Add 0 mL' }).props.accessibilityState?.disabled).toBe(true);
    fireEvent.changeText(screen.getByLabelText('Custom amount'), '5000');
    expect(screen.getByRole('button', { name: 'Add 5000 mL' }).props.accessibilityState?.disabled).toBeFalsy();
  });

  it('disables Add for zero, negative and fractional amounts, and never calls addWater', () => {
    render(<WaterScreen />);
    for (const text of ['0', '-50', '250.5']) {
      fireEvent.changeText(screen.getByLabelText('Custom amount'), text);
      const button = screen.getByRole('button', { name: 'Add 0 mL' });
      expect(button.props.accessibilityState?.disabled).toBe(true);
      fireEvent.press(button);
    }
    expect(mockAddWater).not.toHaveBeenCalled();
    fireEvent.changeText(screen.getByLabelText('Custom amount'), '1');
    expect(screen.getByRole('button', { name: 'Add 1 mL' }).props.accessibilityState?.disabled).toBeFalsy();
  });

  it('explains why Add is disabled, but stays quiet for a blank or valid field', () => {
    render(<WaterScreen />);
    const hint = 'Enter a whole number of mL from 1 to 5000.';
    expect(screen.queryByText(hint)).toBeNull();
    for (const text of ['0', '5001', '250.5']) {
      fireEvent.changeText(screen.getByLabelText('Custom amount'), text);
      expect(screen.getByText(hint)).toBeTruthy();
    }
    fireEvent.changeText(screen.getByLabelText('Custom amount'), '');
    expect(screen.queryByText(hint)).toBeNull();
    fireEvent.changeText(screen.getByLabelText('Custom amount'), '250');
    expect(screen.queryByText(hint)).toBeNull();
  });

  it('stamps a past date at noon local time', () => {
    mockParams = { date: '2020-03-04' };
    render(<WaterScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Add 300 mL' }));
    expect((mockAddWater.mock.calls[0]![2] as Date).getTime()).toBe(new Date('2020-03-04T12:00:00').getTime());
  });

  it('lists entries and removes one by id', () => {
    mockEntries = [{ id: 'w1', amountMl: 250, loggedAt: Date.now() }];
    render(<WaterScreen />);
    expect(screen.queryByText('No water logged yet.')).toBeNull();
    fireEvent.press(screen.getByLabelText('Remove 250 millilitres'));
    expect(mockDeleteWater.mock.calls[0]![1]).toBe('w1');
  });

  it('gives the Remove button at least a 44 pt touch target', () => {
    mockEntries = [{ id: 'w1', amountMl: 250, loggedAt: Date.now() }];
    render(<WaterScreen />);
    const style = StyleSheet.flatten(screen.getByLabelText('Remove 250 millilitres').props.style);
    expect(style.minHeight).toBeGreaterThanOrEqual(44);
    expect(style.minWidth).toBeGreaterThanOrEqual(44);
  });

  it('offers Undo after removing an entry and restores that entry', () => {
    mockEntries = [{ id: 'w1', amountMl: 250, loggedAt: Date.now() }];
    render(<WaterScreen />);
    fireEvent.press(screen.getByLabelText('Remove 250 millilitres'));
    expect(screen.getByText('Removed 250 mL')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    expect(mockRestoreWater.mock.calls[0]![1]).toBe('w1');
    expect(screen.queryByText('Removed 250 mL')).toBeNull();
  });

  it('drops the Undo offer after its timeout without restoring the entry', () => {
    jest.useFakeTimers();
    try {
      mockEntries = [{ id: 'w1', amountMl: 250, loggedAt: Date.now() }];
      render(<WaterScreen />);
      fireEvent.press(screen.getByLabelText('Remove 250 millilitres'));
      expect(screen.getByText('Removed 250 mL')).toBeTruthy();
      act(() => {
        jest.advanceTimersByTime(5000);
      });
      expect(screen.queryByText('Removed 250 mL')).toBeNull();
      expect(mockRestoreWater).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
});
