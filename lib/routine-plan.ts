// Pure — safe on client or server. The planned shape of a routine group on a
// given weekday: which timed items run and how long the block lasts. Shared by
// the Today day timeline and the Google Calendar routine write-back so the two
// can never disagree. Checkbox items take no time and are excluded, matching
// RoutineGroupCard's projected-minutes total.

export interface PlanItem {
  _id: string;
  name: string;
  projectedMinutes: number;
  order: number;
  itemType?: string;
  scheduledDays?: number[];
}

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

/** Timed items scheduled on `weekday` (0 = Sunday), in routine order. */
export function timedItemsOnWeekday<T extends PlanItem>(items: T[], weekday: number): T[] {
  return items
    .filter((i) => i.itemType !== "checkbox" && i.projectedMinutes > 0 && (i.scheduledDays ?? ALL_DAYS).includes(weekday))
    .sort((a, b) => a.order - b.order);
}

export function weekdayOf(dateStr: string): number {
  return new Date(`${dateStr}T12:00:00`).getDay();
}

/** Planned minutes for the group on a date (YYYY-MM-DD). */
export function plannedMinutesOn(items: PlanItem[], dateStr: string): number {
  return timedItemsOnWeekday(items, weekdayOf(dateStr)).reduce((s, i) => s + i.projectedMinutes, 0);
}

export function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export interface WeeklySeries {
  days: number[];          // weekdays sharing exactly this item set
  minutes: number;
  items: { name: string; minutes: number }[];
}

/**
 * Groups weekdays that run the identical set of timed items into one series,
 * e.g. Mon–Fri (5 items, 75m) and Sat (3 items, 40m). Days with no timed items
 * get no series. Used to write one weekly repeating Google event per series.
 */
export function weeklySeries(items: PlanItem[]): WeeklySeries[] {
  const byKey = new Map<string, WeeklySeries>();
  for (const day of ALL_DAYS) {
    const dayItems = timedItemsOnWeekday(items, day);
    if (dayItems.length === 0) continue;
    const key = dayItems.map((i) => `${i._id}:${i.projectedMinutes}`).join("|");
    const existing = byKey.get(key);
    if (existing) {
      existing.days.push(day);
    } else {
      byKey.set(key, {
        days: [day],
        minutes: dayItems.reduce((s, i) => s + i.projectedMinutes, 0),
        items: dayItems.map((i) => ({ name: i.name, minutes: i.projectedMinutes })),
      });
    }
  }
  return Array.from(byKey.values());
}
