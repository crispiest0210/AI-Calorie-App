/**
 * Past-day screen: a valid `date` route param opens that day; anything else
 * (missing, malformed, repeated) shows a "not valid" panel with a way back to
 * Today, rather than quietly opening today's log under a stale link.
 */
import { fireEvent, render } from '@testing-library/react-native';

let mockParams: { date?: string | string[] } = {};
const mockDayView = jest.fn((_props: unknown) => null);

const mockReplace = jest.fn();
const mockScreen = jest.fn((_props: unknown) => null);

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ replace: mockReplace }),
  Stack: { Screen: (props: unknown) => mockScreen(props) },
}));
jest.mock('@/components/DayView', () => ({
  DayView: (props: unknown) => mockDayView(props),
}));

import PastDayScreen from '../app/day/[date]';

describe('PastDayScreen', () => {
  beforeEach(() => {
    mockDayView.mockClear();
    mockScreen.mockClear();
    mockReplace.mockClear();
    mockParams = {};
  });

  it('opens the requested day without the date navigator', () => {
    mockParams = { date: '2024-03-09' };
    render(<PastDayScreen />);
    expect(mockDayView).toHaveBeenCalledWith({ date: '2024-03-09', showDateNav: false });
  });

  it('titles the screen with the day it shows', () => {
    mockParams = { date: '2024-03-09' };
    render(<PastDayScreen />);
    expect(mockScreen).toHaveBeenCalledWith({ options: { title: 'Sat, Mar 9' } });
  });

  it.each([
    ['missing', undefined],
    ['malformed', 'yesterday'],
    ['impossible', '2024-02-31'],
    ['repeated', ['2024-03-09', '2024-03-10']],
  ])('shows a not-valid panel instead of a day when the date is %s', (_label, date) => {
    mockParams = { date };
    const { getByText } = render(<PastDayScreen />);
    expect(getByText("That date isn't valid")).toBeTruthy();
    expect(mockDayView).not.toHaveBeenCalled();
  });

  it('offers a way back to Today from the not-valid panel', () => {
    mockParams = { date: 'yesterday' };
    const { getByText } = render(<PastDayScreen />);
    fireEvent.press(getByText('Go to Today'));
    expect(mockReplace).toHaveBeenCalledWith('/');
  });
});
