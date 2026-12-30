import { connectDB } from "@/lib/mongoose";
import CalendarConnection from "@/models/CalendarConnection";
import RoutineGroup from "@/models/RoutineGroup";
import RoutineItem from "@/models/RoutineItem";
import RoutineCalendarLink, { type IRoutineSeries } from "@/models/RoutineCalendarLink";
import { deleteEvent, insertEvent, patchEvent, GoogleCalendarApiError } from "@/lib/google/calendar";
import { addDays, isValidTimeZone, localDate, zonedMidnight } from "@/lib/calendar/dates";
import { hhmmToMinutes, weeklySeries, type PlanItem, type WeeklySeries } from "@/lib/routine-plan";

// Writes each timed routine group to Google Calendar as weekly repeating
// blocks — one series per distinct weekday plan (e.g. Mon–Fri 75m, Sat 40m).
// Be One owns these events: the app is the truth and Google edits get
// overwritten. Runs lazily from GET /api/calendar/events (each Today load) and
// on settings changes; it only calls Google when a group's plan changed.
// See docs/features/schedule-accuracy.md, "Part 4: Routines on Google Calendar".

const BYDAY = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const LOCK_MS = 30_000;

interface GroupDoc { _id: unknown; name: string; startTime: string | null; timeOfDay: string }
interface ItemDoc extends PlanItem { groupId: unknown }
interface LinkDoc {
  _id: unknown; groupId: string; calendarId: string | null; series: IRoutineSeries[];
  timingSignature: string | null; contentSignature: string | null;
}

/** Naive local "YYYY-MM-DDTHH:MM:00" for date + minutes-from-midnight (may roll over). */
function localDateTime(date: string, minutesFromMidnight: number): string {
  const ms = Date.parse(`${date}T00:00:00Z`) + minutesFromMidnight * 60_000;
  return new Date(ms).toISOString().slice(0, 19);
}

/** First date on/after `from` whose weekday is in `days`. */
function firstOccurrence(from: string, days: number[]): string {
  for (let i = 0; i < 7; i++) {
    const d = addDays(from, i);
    if (days.includes(new Date(`${d}T00:00:00Z`).getUTCDay())) return d;
  }
  return from;
}

function rruleFor(days: number[]): string {
  return `RRULE:FREQ=WEEKLY;BYDAY=${days.map((d) => BYDAY[d]).join(",")}`;
}

function describe(s: WeeklySeries): string {
  const lines = s.items.map((i) => `• ${i.name} — ${i.minutes}m`);
  return `${lines.join("\n")}\n\nManaged by Be One. Change the time or items in the app; edits made here are overwritten.`;
}

function fmtUntil(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, ""); // 20261229T235959Z
}

/**
 * Stops a series before today: past occurrences stay in Google as history,
 * today and later disappear. A series that hasn't started yet is deleted.
 */
async function endSeries(userId: string, calendarId: string, s: IRoutineSeries, today: string, tz: string) {
  try {
    if (s.startDate >= today) {
      await deleteEvent(userId, calendarId, s.eventId);
      return;
    }
    const until = new Date(zonedMidnight(today, tz).getTime() - 1000);
    await patchEvent(userId, calendarId, s.eventId, { recurrence: [`${s.rrule};UNTIL=${fmtUntil(until)}`] });
  } catch (err) {
    // Already deleted by hand in Google: nothing left to end.
    if (err instanceof GoogleCalendarApiError && (err.status === 404 || err.status === 410)) return;
    throw err;
  }
}

async function acquireLock(userId: string, groupId: string): Promise<boolean> {
  const now = new Date();
  try {
    const res = await RoutineCalendarLink.updateOne(
      { userId, groupId, $or: [{ lockedUntil: null }, { lockedUntil: { $lt: now } }] },
      { $set: { lockedUntil: new Date(now.getTime() + LOCK_MS) }, $setOnInsert: { series: [], calendarId: null } },
      { upsert: true }
    );
    return res.modifiedCount + res.upsertedCount > 0;
  } catch (err) {
    if ((err as { code?: number }).code === 11000) return false; // another request holds it
    throw err;
  }
}

async function reconcileGroup(params: {
  userId: string; groupId: string; group: GroupDoc | null; items: ItemDoc[];
  link: LinkDoc | undefined; calendarId: string | null; tz: string; today: string;
}) {
  const { userId, groupId, group, items, link, calendarId, tz, today } = params;

  const active = !!(calendarId && group?.startTime && group.timeOfDay !== "habit");
  const plan = active ? weeklySeries(items) : [];
  const title = group?.name ?? "";
  const timingSignature = plan.length
    ? JSON.stringify({ calendarId, tz, start: group!.startTime, plan: plan.map((p) => [p.days, p.minutes]) })
    : null;
  const contentSignature = plan.length ? JSON.stringify({ title, d: plan.map(describe) }) : null;

  const hasSeries = (link?.series.length ?? 0) > 0;
  if (!timingSignature && !hasSeries) {
    if (link && !group) await RoutineCalendarLink.deleteOne({ userId, groupId });
    return;
  }
  if (link?.timingSignature === timingSignature && link?.contentSignature === contentSignature) return;

  if (!(await acquireLock(userId, groupId))) return;
  try {
    // Re-read under the lock: another request may have just finished this group.
    const fresh = await RoutineCalendarLink.findOne({ userId, groupId }).lean<LinkDoc>();
    if (fresh?.timingSignature === timingSignature && fresh?.contentSignature === contentSignature) return;
    return await applyPlan({ userId, groupId, group, link: fresh ?? undefined, plan, title, timingSignature, contentSignature, calendarId, tz, today });
  } finally {
    await RoutineCalendarLink.updateOne({ userId, groupId }, { $set: { lockedUntil: null } });
  }
}

async function applyPlan(params: {
  userId: string; groupId: string; group: GroupDoc | null; link: LinkDoc | undefined; plan: WeeklySeries[];
  title: string; timingSignature: string | null; contentSignature: string | null;
  calendarId: string | null; tz: string; today: string;
}) {
  const { userId, groupId, group, link, plan, title, timingSignature, contentSignature, calendarId, tz, today } = params;
  const hasSeries = (link?.series.length ?? 0) > 0;
  {
    // Only the title/description changed: patch in place, no new series.
    if (link && hasSeries && link.timingSignature === timingSignature && link.calendarId) {
      for (let i = 0; i < link.series.length; i++) {
        await patchEvent(userId, link.calendarId, link.series[i].eventId, { summary: title, description: describe(plan[i]) });
      }
      await RoutineCalendarLink.updateOne({ userId, groupId }, { $set: { contentSignature, syncedAt: new Date() } });
      return;
    }

    // Timing changed: end the old series (keeping past occurrences), then
    // create the new ones starting today. Progress is saved after each step so
    // a failure part-way never leaves untracked events behind.
    if (link && hasSeries && link.calendarId) {
      for (const s of link.series) await endSeries(userId, link.calendarId, s, today, tz);
    }
    await RoutineCalendarLink.updateOne(
      { userId, groupId },
      { $set: { series: [], calendarId: null, timingSignature: null, contentSignature: null } }
    );

    if (!timingSignature || !calendarId || !group?.startTime) {
      if (!group) await RoutineCalendarLink.deleteOne({ userId, groupId });
      return;
    }

    const startMin = hhmmToMinutes(group.startTime);
    for (const p of plan) {
      const first = firstOccurrence(today, p.days);
      const rrule = rruleFor(p.days);
      const { id } = await insertEvent(userId, calendarId, {
        summary: title,
        description: describe(p),
        start: { dateTime: localDateTime(first, startMin), timeZone: tz },
        end: { dateTime: localDateTime(first, startMin + p.minutes), timeZone: tz },
        recurrence: [rrule],
        // Lets schedule accuracy skip events Be One wrote (lib/calendar/sync.ts).
        extendedProperties: { private: { beOneSource: "routine", beOneGroupId: groupId } },
        reminders: { useDefault: false },
      });
      await RoutineCalendarLink.updateOne(
        { userId, groupId },
        { $set: { calendarId }, $push: { series: { eventId: id, rrule, startDate: first } } }
      );
    }
    await RoutineCalendarLink.updateOne(
      { userId, groupId },
      { $set: { timingSignature, contentSignature, syncedAt: new Date() } }
    );
  }
}

/**
 * Brings every routine group's Google events in line with the app. Cheap when
 * nothing changed (DB reads only). Throws only auth errors (reconnect /
 * not connected); per-group Google failures are logged and retried next call.
 */
export async function reconcileRoutineEvents(userId: string, tzHint?: string | null): Promise<void> {
  await connectDB();
  const conn = await CalendarConnection.findOne({ userId })
    .select("routineCalendarId timeZone")
    .lean<{ routineCalendarId: string | null; timeZone: string | null }>();
  if (!conn) return;

  let tz = conn.timeZone;
  if (isValidTimeZone(tzHint) && tzHint !== conn.timeZone) {
    tz = tzHint;
    await CalendarConnection.updateOne({ userId }, { $set: { timeZone: tz } });
  }
  if (!tz) return; // no client has reported a time zone yet

  const [groups, links] = await Promise.all([
    RoutineGroup.find({ userId, timeOfDay: { $ne: "habit" } }).select("name startTime timeOfDay").lean<GroupDoc[]>(),
    RoutineCalendarLink.find({ userId }).lean<LinkDoc[]>(),
  ]);
  if (!conn.routineCalendarId && links.every((l) => l.series.length === 0)) return;

  const items = await RoutineItem.find({ userId, isActive: true, groupId: { $in: groups.map((g) => g._id) } })
    .select("groupId name projectedMinutes order itemType scheduledDays")
    .lean<ItemDoc[]>();

  const today = localDate(new Date(), tz);
  const groupIds = Array.from(new Set(groups.map((g) => String(g._id)).concat(links.map((l) => l.groupId))));

  for (const groupId of groupIds) {
    try {
      await reconcileGroup({
        userId,
        groupId,
        group: groups.find((g) => String(g._id) === groupId) ?? null,
        items: items.filter((i) => String(i.groupId) === groupId).map((i) => ({ ...i, _id: String(i._id) })),
        link: links.find((l) => l.groupId === groupId),
        calendarId: conn.routineCalendarId,
        tz,
        today,
      });
    } catch (err) {
      if (!(err instanceof GoogleCalendarApiError)) throw err;
      console.log("[routine-calendar] group sync failed — group:", groupId, err.message);
    }
  }
}

/** On disconnect: end every routine series while the token still works. Best effort. */
export async function endAllRoutineEvents(userId: string): Promise<void> {
  try {
    await connectDB();
    const conn = await CalendarConnection.findOne({ userId }).select("timeZone").lean<{ timeZone: string | null }>();
    const tz = conn?.timeZone ?? "UTC";
    const today = localDate(new Date(), tz);
    const links = await RoutineCalendarLink.find({ userId }).lean<LinkDoc[]>();
    for (const l of links) {
      if (!l.calendarId) continue;
      for (const s of l.series) {
        await endSeries(userId, l.calendarId, s, today, tz).catch((err) =>
          console.log("[routine-calendar] end on disconnect failed:", String(err))
        );
      }
    }
  } catch (err) {
    console.log("[routine-calendar] endAllRoutineEvents failed:", String(err));
  } finally {
    await RoutineCalendarLink.deleteMany({ userId }).catch(() => {});
  }
}
