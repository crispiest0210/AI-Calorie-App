/**
 * The amount field. Exposes screen-reader increment/decrement actions so the
 * gram stepper is adjustable without the keyboard (spec 5.6).
 *
 * The text only ever holds a number or a number being typed ("", "1.", ".5"):
 * a "," becomes "." and a keystroke that cannot lead to a number is refused.
 * `onChange` also hands over the parsed value, so no screen has to call
 * dec()/num() on the raw text — "." or "" there would throw during render.
 */
import { Pressable, TextInput, View } from 'react-native';
import { add, dec, normalizeNumberDraft, num, parseUserNumber, type Num } from '@nt/core';
import { MIN_TOUCH_TARGET, radii, spacing, tabularNumbers, typography, useTheme } from '../theme';
import { Text } from './Text';

export interface NumberFieldProps {
  value: string;
  /** `parsed` is the canonical number, or null while the text is blank or half-typed. */
  onChange: (value: string, parsed: Num | null) => void;
  label: string;
  suffix?: string;
  step?: number;
  autoFocus?: boolean;
  /** Called when the keyboard's Done key is pressed. */
  onSubmit?: () => void;
}

export function NumberField({ value, onChange, label, suffix, step = 10, autoFocus = false, onSubmit }: NumberFieldProps) {
  const { colors } = useTheme();

  const nudge = (delta: number) => {
    const sum = add(parseUserNumber(value) ?? '0', delta);
    const next = num(sum.isNegative() ? dec(0) : sum);
    onChange(next, next);
  };

  const type = (text: string) => {
    const draft = normalizeNumberDraft(text);
    if (draft === null) return;
    onChange(draft, parseUserNumber(draft));
  };

  const stepButton = (delta: number, symbol: string, a11y: string) => (
    <Pressable
      onPress={() => nudge(delta)}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      style={({ pressed }) => ({
        width: MIN_TOUCH_TARGET,
        height: MIN_TOUCH_TARGET,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radii.md,
        backgroundColor: pressed ? colors.accentMuted : colors.surfaceRaised,
        borderWidth: 1,
        borderColor: colors.border,
      })}
    >
      <Text variant="heading">{symbol}</Text>
    </Pressable>
  );

  return (
    <View style={{ gap: spacing.sm }}>
      <Text variant="label" tone="muted">
        {label}
      </Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        {stepButton(-step, '−', `Decrease by ${step}`)}
        <View
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: radii.md,
            paddingHorizontal: spacing.md,
            minHeight: MIN_TOUCH_TARGET,
            backgroundColor: colors.surface,
          }}
        >
          <TextInput
            value={value}
            onChangeText={type}
            keyboardType="decimal-pad"
            autoFocus={autoFocus}
            returnKeyType={onSubmit === undefined ? undefined : 'done'}
            onSubmitEditing={onSubmit}
            selectTextOnFocus
            accessibilityLabel={label}
            accessibilityActions={[
              { name: 'increment', label: `Increase by ${step}` },
              { name: 'decrement', label: `Decrease by ${step}` },
            ]}
            onAccessibilityAction={(event) => {
              if (event.nativeEvent.actionName === 'increment') nudge(step);
              else if (event.nativeEvent.actionName === 'decrement') nudge(-step);
            }}
            style={[typography.title, tabularNumbers, { flex: 1, color: colors.text, paddingVertical: spacing.sm }]}
            placeholderTextColor={colors.textFaint}
            placeholder="0"
          />
          {suffix !== undefined && (
            <Text variant="label" tone="muted">
              {suffix}
            </Text>
          )}
        </View>
        {stepButton(step, '+', `Increase by ${step}`)}
      </View>
    </View>
  );
}
