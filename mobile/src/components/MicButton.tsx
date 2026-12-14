import { useEffect, useMemo, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import type { AssistantStatus } from '../lib/assistantReducer';
import { meteringToLevel } from '../lib/audioLevel';
import { colors } from '../theme';

interface Props {
  status: AssistantStatus;
  metering: number;
  disabled?: boolean;
  onPressIn: () => void;
  onPressOut: () => void;
  onInterrupt: () => void;
}

const SIZE = 96;

/** Press-and-hold to talk. While the assistant speaks, a tap interrupts it. */
export function MicButton({ status, metering, disabled, onPressIn, onPressOut, onInterrupt }: Props) {
  // Animated values live in state (not refs) so they are stable and safe to use during render.
  const [level] = useState(() => new Animated.Value(0));
  const [breathe] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.timing(level, {
      toValue: status === 'listening' ? meteringToLevel(metering) : 0,
      duration: 90,
      useNativeDriver: true,
    }).start();
  }, [metering, status, level]);

  useEffect(() => {
    const busy = status === 'thinking' || status === 'transcribing' || status === 'speaking';
    if (!busy) {
      breathe.stopAnimation();
      breathe.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breathe, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(breathe, { toValue: 0, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [status, breathe]);

  const speaking = status === 'speaking' || status === 'thinking';
  const ringColor = status === 'listening' ? colors.listening : speaking ? colors.speaking : colors.accent;
  const ringScale = useMemo(
    () =>
      Animated.add(
        1,
        Animated.add(
          level.interpolate({ inputRange: [0, 1], outputRange: [0, 0.6] }),
          breathe.interpolate({ inputRange: [0, 1], outputRange: [0, 0.18] }),
        ),
      ),
    [level, breathe],
  );

  const label =
    status === 'listening' ? 'Release to send' : speaking ? 'Tap to interrupt' : status === 'transcribing' ? 'Transcribing…' : 'Hold to talk';

  return (
    <View style={styles.wrap}>
      <View style={styles.center}>
        <Animated.View
          pointerEvents="none"
          style={[styles.ring, { borderColor: ringColor, transform: [{ scale: ringScale }], opacity: 0.55 }]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          disabled={disabled}
          onPressIn={speaking ? undefined : onPressIn}
          onPressOut={speaking ? undefined : onPressOut}
          onPress={speaking ? onInterrupt : undefined}
          style={({ pressed }) => [
            styles.button,
            { backgroundColor: status === 'listening' ? colors.listening : speaking ? colors.surfaceAlt : colors.accent },
            pressed && { transform: [{ scale: 0.96 }] },
            disabled && { opacity: 0.4 },
          ]}
        >
          <Text style={styles.icon}>{speaking ? '■' : '🎙'}</Text>
        </Pressable>
      </View>
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 10 },
  center: { width: SIZE * 1.8, height: SIZE * 1.8, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: SIZE + 24, height: SIZE + 24, borderRadius: SIZE, borderWidth: 3 },
  button: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  icon: { fontSize: 34, color: colors.text },
  label: { color: colors.textMuted, fontSize: 13, letterSpacing: 0.3 },
});
