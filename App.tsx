import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { AddHabitSheet } from './src/components/AddHabitSheet';
import { AllLit } from './src/components/AllLit';
import { HabitCard } from './src/components/HabitCard';
import { Splash } from './src/components/Splash';
import { UndoToast } from './src/components/UndoToast';
import { WeekStrip } from './src/components/WeekStrip';
import { initialHabits, type Habit } from './src/data';
import { getHistory, loadHabits, saveHabits, type History } from './src/storage';
import { longestRun, summaryLine } from './src/summary';
import { colors, hues } from './src/theme';

function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduce);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => sub.remove();
  }, []);
  return reduce;
}

const greeting = () => {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
};

// On the web, a long press normally selects text or opens the browser's
// callout menu, which interrupts the hold. Turn those off for the app.
function useWebHoldFix() {
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const style = document.createElement('style');
    style.textContent =
      '*{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}';
    document.head.appendChild(style);
    const block = (e: Event) => e.preventDefault();
    document.addEventListener('contextmenu', block);
    document.addEventListener('selectstart', block);
    return () => {
      style.remove();
      document.removeEventListener('contextmenu', block);
      document.removeEventListener('selectstart', block);
    };
  }, []);
}

export default function App() {
  useWebHoldFix();
  const reduceMotion = useReduceMotion();
  const [showSplash, setShowSplash] = useState(true);
  const [habits, setHabits] = useState(initialHabits);
  // Load what was saved before the first save, so the starter list never
  // overwrites someone's own habits.
  const [restored, setRestored] = useState(false);
  const [history, setHistory] = useState<History>({});
  useEffect(() => {
    let alive = true;
    loadHabits().then((saved) => {
      if (!alive) return;
      if (saved) setHabits(saved);
      setHistory(getHistory());
      setRestored(true);
    });
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    if (restored) saveHabits(habits);
  }, [habits, restored]);

  const toggle = useCallback((id: string) => {
    setHabits((list) =>
      list.map((h) => (h.id === id ? { ...h, done: !h.done, streak: h.streak + (h.done ? -1 : 1) } : h)),
    );
  }, []);
  // The last habit removed, and where it sat, so the toast can put it back exactly.
  const [removed, setRemoved] = useState<{ id: number; habit: Habit; index: number } | null>(null);
  const remove = useCallback(
    (id: string) => {
      const index = habits.findIndex((h) => h.id === id);
      if (index < 0) return;
      setRemoved({ id: Date.now(), habit: habits[index], index });
      setHabits((list) => list.filter((h) => h.id !== id));
    },
    [habits],
  );
  const undoRemove = useCallback(() => {
    if (!removed) return;
    setHabits((list) => {
      if (list.some((h) => h.id === removed.habit.id)) return list;
      const next = [...list];
      next.splice(Math.min(removed.index, next.length), 0, removed.habit);
      return next;
    });
    setRemoved(null);
  }, [removed]);
  const dismissRemoved = useCallback(() => setRemoved(null), []);
  const toast = useMemo(() => (removed ? { id: removed.id, name: removed.habit.name } : null), [removed]);
  const [sheetOpen, setSheetOpen] = useState(false);
  // The habit being edited, if the sheet was opened by swiping a card right.
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = useMemo(() => habits.find((h) => h.id === editingId) ?? null, [habits, editingId]);
  const edit = useCallback((id: string) => setEditingId(id), []);
  const closeSheet = useCallback(() => {
    setSheetOpen(false);
    setEditingId(null);
  }, []);
  const saveHabit = useCallback(
    (h: { name: string; detail: string; hue: Habit['hue'] }) => {
      // An edit keeps the streak and today's state, only the name, amount and color change.
      if (editingId) setHabits((list) => list.map((x) => (x.id === editingId ? { ...x, ...h } : x)));
      else setHabits((list) => [...list, { ...h, id: `${Date.now()}`, streak: 0, done: false }]);
    },
    [editingId],
  );

  // Lit habits settle below the ones still left to do. The order catches up a beat
  // after a hold, so the card finishes lighting before it slides down the list.
  const [settledDone, setSettledDone] = useState<Record<string, boolean>>({});
  const firstOrder = useRef(true);
  useEffect(() => {
    const snapshot = Object.fromEntries(habits.map((h) => [h.id, h.done]));
    const wait = firstOrder.current || !restored ? 0 : 900;
    firstOrder.current = !restored;
    const t = setTimeout(() => setSettledDone(snapshot), wait);
    return () => clearTimeout(t);
  }, [habits, restored]);
  const shown = useMemo(
    () => [...habits].sort((a, b) => Number(settledDone[a.id] ?? a.done) - Number(settledDone[b.id] ?? b.done)),
    [habits, settledDone],
  );

  const doneCount = habits.filter((h) => h.done).length;
  const share = habits.length ? doneCount / habits.length : 0;
  const progress = useSharedValue(0);
  useEffect(() => {
    const target = share;
    progress.value = reduceMotion ? target : withTiming(target, { duration: 700, easing: Easing.bezier(0.16, 1, 0.3, 1) });
  }, [share, progress, reduceMotion]);

  // Count each time the day goes from unfinished to fully lit.
  const allLit = habits.length > 0 && doneCount === habits.length;
  const wasAllLit = useRef(allLit);
  const [burst, setBurst] = useState(0);
  // Saved habits arriving on load shouldn't set it off, only a hold today.
  const settled = useRef(false);
  // Removing the last unlit habit also finishes the day, but only lighting one earns the burst.
  const lastDone = useRef(doneCount);
  useEffect(() => {
    if (allLit && !wasAllLit.current && settled.current && doneCount > lastDone.current) setBurst((n) => n + 1);
    wasAllLit.current = allLit;
    lastDone.current = doneCount;
  }, [allLit, doneCount]);
  useEffect(() => {
    settled.current = restored;
  }, [restored]);

  const run = useMemo(() => longestRun(habits), [habits]);
  const barStyle = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));
  const date = useMemo(
    () => new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }),
    [],
  );

  return (
    <GestureHandlerRootView style={styles.root}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.date}>{date}</Text>
        <Text style={styles.title}>{greeting()}</Text>
        <View style={styles.summary}>
          <Text style={styles.summaryText}>{summaryLine(habits)}</Text>
          <View>
            <View style={styles.track}>
              <Animated.View style={[styles.bar, barStyle]} />
            </View>
            <AllLit burst={burst} reduceMotion={reduceMotion} />
          </View>
          {run && (
            <Text style={styles.run}>
              Longest run <Text style={styles.runStrong}>{run.name}</Text>, {run.days} {run.days === 1 ? 'day' : 'days'}
            </Text>
          )}
        </View>
        <WeekStrip today={share} history={history} reduceMotion={reduceMotion} />
        <Text style={styles.section}>Today</Text>
        <View style={styles.list}>
          {shown.map((h, i) => (
            <HabitCard key={h.id} habit={h} index={i} onToggle={toggle} onRemove={remove} onEdit={edit} reduceMotion={reduceMotion} />
          ))}
        </View>
        <Pressable
          onPress={() => setSheetOpen(true)}
          style={({ pressed }) => [styles.newHabit, pressed && styles.newHabitPressed]}
          accessibilityRole="button"
        >
          <Text style={styles.newHabitPlus}>+</Text>
          <Text style={styles.newHabitText}>New habit</Text>
        </Pressable>
        <Text style={styles.footnote}>Hold a habit to light it. Hold again to undo. Swipe right to edit, left to remove.</Text>
      </ScrollView>
      <UndoToast message={toast} onUndo={undoRemove} onDismiss={dismissRemoved} reduceMotion={reduceMotion} />
      <AddHabitSheet open={sheetOpen || editing !== null} onClose={closeSheet} onAdd={saveHabit} editing={editing} reduceMotion={reduceMotion} />
      {showSplash && !reduceMotion && <Splash onDone={() => setShowSplash(false)} />}
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.paper },
  scroll: { paddingHorizontal: 20, paddingTop: 72, paddingBottom: 48, maxWidth: 520, width: '100%', alignSelf: 'center' },
  date: { fontSize: 13, color: colors.mute, textTransform: 'uppercase', letterSpacing: 1 },
  title: { fontSize: 34, fontWeight: '700', color: colors.ink, letterSpacing: -0.8, marginTop: 4 },
  summary: { marginTop: 22, marginBottom: 22, gap: 10 },
  summaryText: { fontSize: 15, color: colors.ink },
  run: { fontSize: 13, color: colors.mute },
  runStrong: { color: colors.ink, fontWeight: '600' },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.line, overflow: 'hidden' },
  bar: { height: 8, borderRadius: 4, backgroundColor: hues.amber.base },
  section: { marginTop: 26, marginBottom: 10, fontSize: 13, color: colors.mute, textTransform: 'uppercase', letterSpacing: 1 },
  list: { gap: 12 },
  newHabit: {
    marginTop: 12,
    height: 56,
    borderRadius: 22,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.line,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  newHabitPressed: { backgroundColor: colors.card, transform: [{ scale: 0.98 }] },
  newHabitPlus: { fontSize: 20, color: colors.mute, marginTop: -2 },
  newHabitText: { fontSize: 15, fontWeight: '600', color: colors.mute },
  footnote: { marginTop: 22, textAlign: 'center', fontSize: 13, color: colors.mute },
});
