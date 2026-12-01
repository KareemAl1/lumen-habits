// Streak lengths worth celebrating. Spaced so the first few come quickly and the
// later ones feel earned.
export const MILESTONES = [7, 14, 30, 50, 100, 365] as const;

/** The milestone this streak just reached, or null if it isn't one. */
export function milestoneReached(streak: number): number | null {
  return (MILESTONES as readonly number[]).includes(streak) ? streak : null;
}

/** The next milestone above this streak, or null once past the last one. */
export function nextMilestone(streak: number): number | null {
  return MILESTONES.find((m) => m > streak) ?? null;
}

/** Short words for a milestone: one week, two weeks, then plain days. */
export function milestoneLabel(days: number): string {
  if (days === 7) return 'One week';
  if (days === 14) return 'Two weeks';
  if (days === 365) return 'One year';
  return `${days} days`;
}
