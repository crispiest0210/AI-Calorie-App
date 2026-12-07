import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** Spec 5.5: all motion respects the system Reduce Motion setting. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (active) setReduced(value);
      })
      // If the platform can't answer, keep motion on rather than leave an unhandled rejection.
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  return reduced;
}
