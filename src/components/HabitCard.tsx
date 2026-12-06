import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  LinearTransition,
  interpolate,
  interpolateColor,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import Svg, { Circle, Path } from 'react-native-svg';
import type { Habit } from '../data';
import { colors, hues } from '../theme';
import { RollingNumber } from './RollingNumber';
import { milestoneLabel, milestoneReached, nextMilestone } from '../milestones';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPath = Animated.createAnimatedComponent(Path);

const HOLD_MS = 850;
const RING = 44;
const STROKE = 3;
const R = (RING - STROKE) / 2;
const CIRC = 2 * Math.PI * R;

// How far left a card has to travel, as a share of its width, before letting go removes it.
const REMOVE_AT = 0.38;
// Editing is gentler, so a shorter pull to the right is enough to open it.
const EDIT_AT = 0.22;

type Props = {
  habit: Habit;
  index: number;
  onToggle: (id: string) => void;
  onRemove: (id: string) => void;
  onEdit: (id: string) => void;
  reduceMotion: boolean;
};

const tick = (style: Haptics.ImpactFeedbackStyle) => {
  if (Platform.OS !== 'web') Haptics.impactAsync(style);
};
const success = () => {
  if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
};

// Once a habit is lit, its second line points at the next milestone so there's
// always something just ahead to keep the streak going for.
function litLine(streak: number): string {
  const next = nextMilestone(streak);
  if (next === null) return 'Lit for today';
  const left = next - streak;
  return `Lit for today · ${left} more to ${next}`;
}

// Hold a card to light it. The ring fills while you hold; let go early and it
// springs back. Holding a lit card dims it again. Swipe it left to remove it,
// or right to edit it.
export function HabitCard({ habit, index, onToggle, onRemove, onEdit, reduceMotion }: Props) {
  const hue = hues[habit.hue];
  const hold = useSharedValue(0);
  const lit = useSharedValue(habit.done ? 1 : 0);
  const press = useSharedValue(0);
  const enter = useSharedValue(reduceMotion ? 1 : 0);
  const x = useSharedValue(0);
  const width = useSharedValue(360);
  // Whether the swipe has gone far enough that letting go would remove the card.
  const armed = useSharedValue(0);
  // The same for pulling right, where letting go opens the habit for editing.
  const armedEdit = useSharedValue(0);

  // A streak that lands on a milestone (7, 14, 30...) gets a moment: a chip pops
  // in under the count, the count swells, and a second, heavier haptic lands.
  const [milestone, setMilestone] = useState<number | null>(null);
  const flare = useSharedValue(0);
  const prevStreak = useRef(habit.streak);
  useEffect(() => {
    const rose = habit.streak > prevStreak.current;
    prevStreak.current = habit.streak;
    const hit = rose && habit.done ? milestoneReached(habit.streak) : null;
    if (!hit) return;
    setMilestone(hit);
    if (Platform.OS !== 'web') setTimeout(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy), 180);
    flare.value = reduceMotion
      ? 1
      : withSequence(withSpring(1, { damping: 9, stiffness: 220 }), withDelay(2200, withTiming(0, { duration: 420 })));
    const t = setTimeout(() => setMilestone(null), reduceMotion ? 2600 : 2900);
    return () => clearTimeout(t);
  }, [habit.streak, habit.done, flare, reduceMotion]);

  const flareNumStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 + flare.value * 0.18 }] }));
  const chipStyle = useAnimatedStyle(() => ({
    opacity: flare.value,
    transform: [{ translateY: (1 - flare.value) * 6 }, { scale: 0.85 + flare.value * 0.15 }],
  }));

  useEffect(() => {
    lit.value = reduceMotion ? (habit.done ? 1 : 0) : withTiming(habit.done ? 1 : 0, { duration: 520, easing: Easing.bezier(0.16, 1, 0.3, 1) });
  }, [habit.done, lit, reduceMotion]);

  useEffect(() => {
    if (reduceMotion) return;
    const t = setTimeout(() => {
      enter.value = withSpring(1, { damping: 18, stiffness: 140 });
    }, 120 + index * 70);
    return () => clearTimeout(t);
  }, [enter, index, reduceMotion]);

  const finish = () => {
    success();
    onToggle(habit.id);
  };

  const onPressIn = () => {
    tick(Haptics.ImpactFeedbackStyle.Light);
    press.value = withSpring(1, { damping: 20, stiffness: 300 });
    hold.value = withTiming(1, { duration: reduceMotion ? 400 : HOLD_MS, easing: Easing.linear }, (finished) => {
      if (finished) {
        hold.value = withTiming(0, { duration: 320 });
        scheduleOnRN(finish);
      }
    });
  };

  const onPressOut = () => {
    press.value = withSpring(0, { damping: 14, stiffness: 220 });
    if (hold.value < 1) hold.value = withSpring(0, { damping: 16, stiffness: 180 });
  };

  const remove = () => onRemove(habit.id);
  const edit = () => onEdit(habit.id);
  const arm = () => tick(Haptics.ImpactFeedbackStyle.Medium);

  // A sideways drag takes over from the hold, so starting a swipe never lights the habit.
  const swipe = Gesture.Pan()
    .activeOffsetX([-14, 14])
    .failOffsetY([-10, 10])
    .onStart(() => {
      hold.value = withSpring(0, { damping: 16, stiffness: 180 });
      press.value = withSpring(0, { damping: 14, stiffness: 220 });
    })
    .onChange((e) => {
      const next = x.value + e.changeX;
      // Left removes. Right edits, and past the edit point it pulls with resistance.
      const editAt = width.value * EDIT_AT;
      x.value = next > editAt ? editAt + (next - editAt) * 0.35 : next;
      const past = -x.value > width.value * REMOVE_AT ? 1 : 0;
      if (past !== armed.value) {
        armed.value = past;
        if (past) scheduleOnRN(arm);
      }
      const pastEdit = x.value >= editAt * 0.98 ? 1 : 0;
      if (pastEdit !== armedEdit.value) {
        armedEdit.value = pastEdit;
        if (pastEdit) scheduleOnRN(arm);
      }
    })
    .onEnd((e) => {
      const flung = e.velocityX < -1100 && x.value < -40;
      if (armedEdit.value) {
        // Edit doesn't take the card away, it settles back as the sheet rises.
        x.value = withSpring(0, { damping: 18, stiffness: 220, velocity: e.velocityX });
        armedEdit.value = 0;
        scheduleOnRN(edit);
        return;
      }
      if (armed.value || flung) {
        x.value = withTiming(-width.value * 1.1, { duration: reduceMotion ? 0 : 200, easing: Easing.in(Easing.quad) }, (f) => {
          if (f) scheduleOnRN(remove);
        });
      } else {
        x.value = withSpring(0, { damping: 18, stiffness: 220, velocity: e.velocityX });
      }
      armed.value = 0;
    });

  const cardStyle = useAnimatedStyle(() => ({
    opacity: enter.value,
    transform: [
      { translateX: x.value },
      { translateY: interpolate(enter.value, [0, 1], [18, 0]) },
      { scale: 1 - press.value * 0.025 },
    ],
    backgroundColor: interpolateColor(lit.value, [0, 1], [colors.card, hue.soft]),
    shadowColor: hue.base,
    shadowOpacity: lit.value * 0.35,
    shadowRadius: 10 + lit.value * 14,
  }));

  const ringProps = useAnimatedProps(() => ({
    strokeDashoffset: CIRC * (1 - Math.max(hold.value, lit.value)),
  }));

  const dotStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(lit.value, [0, 1], [colors.line, hue.base]),
    transform: [{ scale: 0.72 + lit.value * 0.28 + hold.value * 0.12 }],
  }));

  const checkProps = useAnimatedProps(() => ({
    strokeDashoffset: 18 * (1 - lit.value),
  }));

  // The label behind the card fades in as it slides, and warms up once letting go would remove it.
  const underStyle = useAnimatedStyle(() => ({
    opacity: interpolate(-x.value, [0, 40], [0, 1], 'clamp'),
    backgroundColor: interpolateColor(armed.value, [0, 1], [colors.line, '#E05A4E']),
  }));
  const underTextStyle = useAnimatedStyle(() => ({
    color: interpolateColor(armed.value, [0, 1], [colors.mute, '#FFFFFF']),
    transform: [{ scale: withSpring(armed.value ? 1.08 : 1, { damping: 12, stiffness: 260 }) }],
  }));
  // Pulling right shows Edit on the left, in the habit's own color once it's ready.
  const editUnderStyle = useAnimatedStyle(() => ({
    opacity: interpolate(x.value, [0, 30], [0, 1], 'clamp'),
    backgroundColor: interpolateColor(armedEdit.value, [0, 1], [colors.line, hue.base]),
  }));
  const editTextStyle = useAnimatedStyle(() => ({
    color: interpolateColor(armedEdit.value, [0, 1], [colors.mute, '#FFFFFF']),
    transform: [{ scale: withSpring(armedEdit.value ? 1.08 : 1, { damping: 12, stiffness: 260 }) }],
  }));

  return (
    <Animated.View
      style={styles.row}
      layout={reduceMotion ? undefined : LinearTransition.springify().damping(20).stiffness(180)}
      onLayout={(e) => {
        width.value = e.nativeEvent.layout.width;
      }}
    >
      <Animated.View style={[styles.under, underStyle]} pointerEvents="none">
        <Animated.Text style={[styles.underText, underTextStyle]}>Remove</Animated.Text>
      </Animated.View>
      <Animated.View style={[styles.under, styles.underEdit, editUnderStyle]} pointerEvents="none">
        <Animated.Text style={[styles.underText, editTextStyle]}>Edit</Animated.Text>
      </Animated.View>
      <GestureDetector gesture={swipe}>
        <Pressable
          onPressIn={onPressIn}
          onPressOut={onPressOut}
          accessibilityRole="button"
          accessibilityLabel={`${habit.name}, ${habit.detail}, ${habit.done ? 'done' : 'not done'}`}
          accessibilityHint={habit.done ? 'Hold to mark as not done' : 'Hold to mark as done'}
          onAccessibilityTap={() => onToggle(habit.id)}
          accessibilityActions={[{ name: 'activate' }, { name: 'edit', label: 'Edit habit' }, { name: 'remove', label: 'Remove habit' }]}
          onAccessibilityAction={(e) => {
            if (e.nativeEvent.actionName === 'remove') onRemove(habit.id);
            else if (e.nativeEvent.actionName === 'edit') onEdit(habit.id);
            else onToggle(habit.id);
          }}
          delayLongPress={10_000}
          unstable_pressDelay={0}
          style={styles.pressable}
        >
          <Animated.View style={[styles.card, cardStyle]}>
            <View style={styles.ringWrap}>
              <Svg width={RING} height={RING} style={StyleSheet.absoluteFill}>
                <Circle cx={RING / 2} cy={RING / 2} r={R} stroke={colors.line} strokeWidth={STROKE} fill="none" />
                <AnimatedCircle
                  cx={RING / 2}
                  cy={RING / 2}
                  r={R}
                  stroke={hue.base}
                  strokeWidth={STROKE}
                  strokeLinecap="round"
                  fill="none"
                  strokeDasharray={CIRC}
                  animatedProps={ringProps}
                  transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
                />
              </Svg>
              <Animated.View style={[styles.dot, dotStyle]}>
                <Svg width={16} height={16} viewBox="0 0 16 16">
                  <AnimatedPath
                    d="M3.5 8.5l3 3 6-7"
                    stroke="#fff"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                    strokeDasharray={18}
                    animatedProps={checkProps}
                  />
                </Svg>
              </Animated.View>
            </View>
            <View style={styles.copy}>
              <Text style={styles.name}>{habit.name}</Text>
              <Text style={styles.detail} numberOfLines={1}>{habit.done ? litLine(habit.streak) : `${habit.detail} · hold to light`}</Text>
            </View>
            <View style={styles.streak}>
              <Animated.View style={flareNumStyle}>
                <RollingNumber value={habit.streak} style={styles.streakNum} reduceMotion={reduceMotion} />
              </Animated.View>
              <Text style={styles.streakLabel}>days</Text>
              {milestone !== null && (
                <Animated.View
                  style={[styles.chip, { backgroundColor: hue.base }, chipStyle]}
                  accessibilityLiveRegion="polite"
                  accessibilityLabel={`${milestoneLabel(milestone)} streak on ${habit.name}`}
                >
                  <Text style={styles.chipText} numberOfLines={1}>{milestoneLabel(milestone)}!</Text>
                </Animated.View>
              )}
            </View>
          </Animated.View>
        </Pressable>
      </GestureDetector>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { position: 'relative' },
  under: {
    ...StyleSheet.absoluteFill,
    borderRadius: 22,
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  underEdit: { alignItems: 'flex-start' },
  underText: { fontSize: 14, fontWeight: '700', letterSpacing: 0.2 },
  pressable: Platform.OS === 'web' ? ({ touchAction: 'pan-y', userSelect: 'none' } as object) : {},
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.line,
    shadowOffset: { width: 0, height: 8 },
  },
  ringWrap: { width: RING, height: RING, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, gap: 3 },
  name: { fontSize: 17, fontWeight: '600', color: colors.ink, letterSpacing: -0.2 },
  detail: { fontSize: 13, color: colors.mute },
  streak: { alignItems: 'flex-end' },
  streakNum: { fontSize: 22, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },
  streakLabel: { fontSize: 11, color: colors.mute, marginTop: -2 },
  chip: { position: 'absolute', right: -6, top: -30, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  chipText: { fontSize: 12, fontWeight: '800', color: '#fff', letterSpacing: 0.2, ...(Platform.OS === 'web' ? ({ whiteSpace: 'nowrap' } as object) : {}) },
});
