import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { colors } from '../theme';

const SHOW_MS = 4500;

type Props = {
  /** What was just removed. A new name (or the same one again) shows the toast fresh. */
  message: { id: number; name: string } | null;
  onUndo: () => void;
  onDismiss: () => void;
  reduceMotion: boolean;
};

// A small dark bar that rises after a habit is removed and offers it back for a few seconds.
// A thin line along the bottom drains to show how long the offer lasts.
export function UndoToast({ message, onUndo, onDismiss, reduceMotion }: Props) {
  const y = useSharedValue(120);
  const left = useSharedValue(1);
  const [shown, setShown] = useState(message);

  useEffect(() => {
    if (!message) {
      const hide = () => setShown(null);
      if (reduceMotion) {
        y.value = 120;
        hide();
      } else {
        y.value = withTiming(120, { duration: 220, easing: Easing.in(Easing.quad) }, (f) => {
          if (f) scheduleOnRN(hide);
        });
      }
      return;
    }
    setShown(message);
    y.value = reduceMotion ? 0 : withSpring(0, { damping: 20, stiffness: 240 });
    left.value = 1;
    left.value = withTiming(0, { duration: SHOW_MS, easing: Easing.linear });
    const t = setTimeout(onDismiss, SHOW_MS);
    return () => clearTimeout(t);
  }, [message, onDismiss, reduceMotion, left, y]);

  const barStyle = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const lineStyle = useAnimatedStyle(() => ({ width: `${left.value * 100}%` }));

  if (!shown) return null;

  const undo = () => {
    if (Platform.OS !== 'web') Haptics.selectionAsync();
    onUndo();
  };

  return (
    <View style={styles.wrap} pointerEvents="box-none">
      <Animated.View style={[styles.bar, barStyle]} accessibilityLiveRegion="polite">
        <Text style={styles.text} numberOfLines={1}>
          Removed {shown.name}
        </Text>
        <Pressable onPress={undo} hitSlop={12} accessibilityRole="button" accessibilityLabel={`Undo removing ${shown.name}`}>
          {({ pressed }) => <Text style={[styles.undo, pressed && styles.undoPressed]}>Undo</Text>}
        </Pressable>
        <Animated.View style={[styles.line, lineStyle]} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 28, alignItems: 'center', paddingHorizontal: 20 },
  bar: {
    width: '100%',
    maxWidth: 480,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderRadius: 18,
    backgroundColor: colors.ink,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
  text: { flex: 1, fontSize: 15, color: colors.card },
  undo: { fontSize: 15, fontWeight: '700', color: '#F2A43A' },
  undoPressed: { opacity: 0.6 },
  line: { position: 'absolute', left: 0, bottom: 0, height: 2, backgroundColor: 'rgba(242,164,58,0.6)' },
});
