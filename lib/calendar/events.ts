import { connectDB } from "@/lib/mongoose";
import CalendarEvent from "@/models/CalendarEvent";
import EventMark, { type EventMarkValue } from "@/models/EventMark";
import { MARK_WINDOW_MS, addDays, localDate, mondayOf } from "@/lib/calendar/dates";

// Read models for the Today Events section and the Analytics accuracy card.
// See docs/features/schedule-accuracy.md, "Events API".

export interface DayEvent {
  calendarId: string;
  googleEventId: string;
  title: string;
  start: string;   // ISO
  end: string;     // ISO
  isRepeatable: boolean;
  status: "confirmed" | "tentative" | "cancelled";
  mark: EventMarkValue | null;
  markable: boolean;
  removed: boolean; // marked, but Google no longer has it — shown from the mark's snapshot
}

interface CachedEvent {
  calendarId: string; googleEventId: string; title: string; start: Date; end: Date;
  isRepeatable: boolean; status: DayEvent["status"];
}
interface MarkDoc {
  calendarId: string; googleEventId: string; title: string; scheduledStart: Date; scheduledEnd: Date;
  isRepeatable: boolean; mark: EventMarkValue; date: string;
}

const key = (calendarId: string, googleEventId: string) => `${calendarId}\u0000${googleEventId}`;

export function isWithinMarkWindow(start: Date, now = new Date()): boolean {
  const age = now.getTime() - start.getTime();
  return age >= 0 && age <= MARK_WINDOW_MS;
}

export async function getDayEvents(userId: string, date: string, now = new Date()): Promise<DayEvent[]> {
  await connectDB();
  const [cached, marks] = await Promise.all([
    CalendarEvent.find({ userId, date }).lean<CachedEvent[]>(),
    EventMark.find({ userId, date }).lean<MarkDoc[]>(),
  ]);

  // Marks for cached events can live under a different `date` if the event
  // moved after marking — fetch those too so the row shows its mark.
  const markByKey = new Map(marks.map((m) => [key(m.calendarId, m.googleEventId), m]));
  const missing = cached.filter((c) => !markByKey.has(key(c.calendarId, c.googleEventId)));
  if (missing.length) {
    const extra = await EventMark.find({
      userId,
      $or: missing.map((c) => ({ calendarId: c.calendarId, googleEventId: c.googleEventId })),
    }).lean<MarkDoc[]>();
    for (const m of extra) markByKey.set(key(m.calendarId, m.googleEventId), m);
  }

  const out: DayEvent[] = cached.map((c) => {
    const m = markByKey.get(key(c.calendarId, c.googleEventId));
    return {
      calendarId: c.calendarId,
      googleEventId: c.googleEventId,
      title: c.title,
      start: c.start.toISOString(),
      end: c.end.toISOString(),
      isRepeatable: c.isRepeatable,
      status: c.status,
      mark: m?.mark ?? null,
      markable: c.status !== "cancelled" && isWithinMarkWindow(c.start, now),
      removed: false,
    };
  });

  // Marked events Google no longer has, shown from their snapshot.
  const cachedKeys = new Set(cached.map((c) => key(c.calendarId, c.googleEventId)));
  for (const m of marks) {
    if (cachedKeys.has(key(m.calendarId, m.googleEventId))) continue;
    out.push({
      calendarId: m.calendarId,
      googleEventId: m.googleEventId,
      title: m.title,
      start: m.scheduledStart.toISOString(),
      end: m.scheduledEnd.toISOString(),
      isRepeatable: m.isRepeatable,
      status: "confirmed",
      mark: m.mark,
      markable: false,
      removed: true,
    });
  }

  return out.sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
}

export interface WeekAccuracy {
  weekStart: string;
  yes: number;
  no: number;
  cancelled: number;
  unmarked: number;
  pct: number | null; // null when yes + no === 0
}

async function weekAccuracy(userId: string, weekStart: string, now: Date): Promise<WeekAccuracy> {
  const weekEnd = addDays(weekStart, 7); // exclusive
  const [marks, repeatables] = await Promise.all([
    EventMark.find({ userId, isRepeatable: true, date: { $gte: weekStart, $lt: weekEnd } })
      .select("calendarId googleEventId mark")
      .lean<{ calendarId: string; googleEventId: string; mark: EventMarkValue }[]>(),
    CalendarEvent.find({
      userId,
      isRepeatable: true,
      status: { $ne: "cancelled" },
      date: { $gte: weekStart, $lt: weekEnd },
      start: { $lte: now },
    })
      .select("calendarId googleEventId")
      .lean<{ calendarId: string; googleEventId: string }[]>(),
  ]);

  const yes = marks.filter((m) => m.mark === "yes").length;
  const no = marks.filter((m) => m.mark === "no").length;
  const cancelled = marks.filter((m) => m.mark === "cancelled").length;

  // An event marked under another week (it moved) still counts as marked.
  let unmarked = 0;
  if (repeatables.length) {
    const marked = await EventMark.find({
      userId,
      $or: repeatables.map((e) => ({ calendarId: e.calendarId, googleEventId: e.googleEventId })),
    })
      .select("calendarId googleEventId")
      .lean<{ calendarId: string; googleEventId: string }[]>();
    const markedKeys = new Set(marked.map((m) => key(m.calendarId, m.googleEventId)));
    unmarked = repeatables.filter((e) => !markedKeys.has(key(e.calendarId, e.googleEventId))).length;
  }

  return { weekStart, yes, no, cancelled, unmarked, pct: yes + no > 0 ? Math.round((yes / (yes + no)) * 100) : null };
}

export async function getAccuracy(userId: string, tz: string, now = new Date()) {
  await connectDB();
  const thisWeekStart = mondayOf(localDate(now, tz));
  const [thisWeek, lastWeek] = await Promise.all([
    weekAccuracy(userId, thisWeekStart, now),
    weekAccuracy(userId, addDays(thisWeekStart, -7), now),
  ]);
  return { thisWeek, lastWeek };
}
