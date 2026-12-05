import { act, renderHook } from '@testing-library/react-native';
import { useDebounced } from '@/hooks/useDebounced';

describe('useDebounced', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('returns the initial value immediately', () => {
    const { result } = renderHook(() => useDebounced('apple', 300));
    expect(result.current).toBe('apple');
  });

  it('only adopts a new value once the delay has passed', () => {
    const { result, rerender } = renderHook(({ value }: { value: string }) => useDebounced(value, 300), {
      initialProps: { value: 'a' },
    });
    rerender({ value: 'ap' });
    act(() => jest.advanceTimersByTime(299));
    expect(result.current).toBe('a');
    act(() => jest.advanceTimersByTime(1));
    expect(result.current).toBe('ap');
  });

  it('restarts the delay on every change, so only the last value lands', () => {
    const { result, rerender } = renderHook(({ value }: { value: string }) => useDebounced(value, 300), {
      initialProps: { value: 'a' },
    });
    rerender({ value: 'ap' });
    act(() => jest.advanceTimersByTime(200));
    rerender({ value: 'app' });
    act(() => jest.advanceTimersByTime(200));
    expect(result.current).toBe('a');
    act(() => jest.advanceTimersByTime(100));
    expect(result.current).toBe('app');
  });
});
