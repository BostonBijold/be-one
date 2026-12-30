import type { AnyBulkWriteOperation } from "mongoose";
import { connectDB } from "@/lib/mongoose";
import CalendarConnection from "@/models/CalendarConnection";
import CalendarEvent, { type ICalendarEvent } from "@/models/CalendarEvent";
import { listEvents, GoogleCalendarApiError, type GoogleEvent } from "@/lib/google/calendar";
import { CalendarNotConnectedError } from "@/lib/google/token";
import { addDays, localDate, mondayOf, zonedMidnight } from "@/lib/calendar/dates";

// Windowed re-fetch of the user's tracked calendars into CalendarEvent.
// Deliberately not Google's syncToken — see docs/features/schedule-accuracy.md,
// "Sync strategy".

const SYNC_THROTTLE_MS = 2 * 60 * 1000;
const TRACKED_EVENT_TYPES = new Set(["default", "focusTime"]);

export interface SyncResult {
  synced: boolean;          // false = throttled (cache is recent enough)
  failedCalendars: string[];
}

/** Window: Monday of last week through the end of tomorrow, in `tz`. */
export function syncWindow(tz: string, now = new Date()) {
  const today = localDate(now, tz);
  const startDate = addDays(mondayOf(today), -7);
  const endDate = addDays(today, 2); // exclusive: midnight starting the day after tomorrow
  return { timeMin: zonedMidnight(startDate, tz), timeMax: zonedMidnight(endDate, tz) };
}

type CachedFields = Omit<ICalendarEvent, keyof import("mongoose").Document | "userId" | "calendarId" | "googleEventId" | "syncedAt">;

/**
 * Maps a Google event to cache fields, or null to skip it. Minimal cancelled
 * instances carry only id/status/recurringEventId/originalStartTime, so title
 * and end are left unset for those (the existing cached values are kept).
 */
function toCached(ev: GoogleEvent, tz: string): Partial<CachedFields> | null {
  if (ev.extendedProperties?.private?.beOneSource) return null; // written by Be One (/work)
  if (ev.eventType && !TRACKED_EVENT_TYPES.has(ev.eventType)) return null;

  if (ev.status === "cancelled") {
    // A cancelled one-off is a removed event: drop it (it stays out of the upsert set).
    if (!ev.recurringEventId) return null;
    const startIso = ev.originalStartTime?.dateTime ?? ev.start?.dateTime;
    if (!startIso) return null; // all-day occurrence
    const start = new Date(startIso);
    const fields: Partial<CachedFields> = {
      status: "cancelled",
      recurringEventId: ev.recurringEventId,
      isRepeatable: true,
      start,
      date: localDate(start, tz),
    };
    if (ev.summary) fields.title = ev.summary;
    if (ev.end?.dateTime) fields.end = new Date(ev.end.dateTime);
    return fields;
  }

  if (!ev.start?.dateTime || !ev.end?.dateTime) return null; // all-day
  if (ev.attendees?.find((a) => a.self)?.responseStatus === "declined") return null;

  const start = new Date(ev.start.dateTime);
  return {
    status: ev.status === "tentative" ? "tentative" : "confirmed",
    recurringEventId: ev.recurringEventId ?? null,
    isRepeatable: !!ev.recurringEventId,
    title: ev.summary?.trim() || "(No title)",
    start,
    end: new Date(ev.end.dateTime),
    date: localDate(start, tz),
    eventType: ev.eventType ?? "default",
  };
}

export async function syncCalendarEvents(
  userId: string,
  tz: string,
  opts: { force?: boolean } = {}
): Promise<SyncResult> {
  await connectDB();
  const conn = await CalendarConnection.findOne({ userId }).lean<{
    readCalendarIds: string[];
    lastSyncedAt: Date | null;
  }>();
  if (!conn) throw new CalendarNotConnectedError();

  // Calendars no longer tracked drop out of the cache (their marks stay).
  await CalendarEvent.deleteMany({ userId, calendarId: { $nin: conn.readCalendarIds } });

  if (!opts.force && conn.lastSyncedAt && Date.now() - new Date(conn.lastSyncedAt).getTime() < SYNC_THROTTLE_MS) {
    return { synced: false, failedCalendars: [] };
  }

  const syncStart = new Date();
  const window = syncWindow(tz, syncStart);
  const failedCalendars: string[] = [];

  for (const calendarId of conn.readCalendarIds) {
    let events: GoogleEvent[];
    try {
      events = await listEvents(userId, calendarId, window);
    } catch (err) {
      // One bad calendar (deleted, access removed) shouldn't sink the rest.
      // Auth failures (reconnect/not-connected) are not GoogleCalendarApiError and propagate.
      if (err instanceof GoogleCalendarApiError) {
        console.log("[calendar] sync skipped calendar —", err.message);
        failedCalendars.push(calendarId);
        continue;
      }
      throw err;
    }

    const ops: AnyBulkWriteOperation<ICalendarEvent>[] = [];
    for (const ev of events) {
      const fields = toCached(ev, tz);
      if (!fields) continue;
      const setOnInsert: Partial<CachedFields> = {};
      if (fields.title === undefined) setOnInsert.title = "(Cancelled event)";
      if (fields.end === undefined && fields.start) setOnInsert.end = fields.start;
      if (fields.eventType === undefined) setOnInsert.eventType = "default";
      ops.push({
        updateOne: {
          filter: { userId, calendarId, googleEventId: ev.id },
          update: { $set: { ...fields, syncedAt: syncStart }, $setOnInsert: setOnInsert },
          upsert: true,
        },
      });
    }
    if (ops.length) await CalendarEvent.bulkWrite(ops, { ordered: false });

    // Anything in the window Google didn't return (or that we now skip) is
    // removed/moved-out/declined: drop it from the cache. Only for calendars
    // that synced successfully.
    await CalendarEvent.deleteMany({
      userId,
      calendarId,
      start: { $gte: window.timeMin, $lt: window.timeMax },
      syncedAt: { $lt: syncStart },
    });
  }

  await CalendarConnection.updateOne({ userId }, { $set: { lastSyncedAt: syncStart } });
  return { synced: true, failedCalendars };
}
