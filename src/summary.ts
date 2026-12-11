import type { Habit } from './data';

/**
 * The line under the greeting. When only one habit is left it names it,
 * so the last thing to do today is right there at the top.
 */
export function summaryLine(habits: readonly Habit[]): string {
  if (habits.length === 0) return 'No habits yet. Add one below.';
  const left = habits.filter((h) => !h.done);
  if (left.length === 0) return 'Every light is on today.';
  if (left.length === 1) return `One left: ${left[0].name}`;
  return `${habits.length - left.length} of ${habits.length} lit today`;
}

/** The habit with the longest running streak, for the small line under the bar. */
export function longestRun(habits: readonly Habit[]): { name: string; days: number } | null {
  let best: Habit | null = null;
  for (const h of habits) if (h.streak > 0 && (!best || h.streak > best.streak)) best = h;
  return best ? { name: best.name, days: best.streak } : null;
}
