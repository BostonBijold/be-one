import WorkSession, { type IWorkSession } from "@/models/work/WorkSession";
import {
  deleteEvent,
  insertEvent,
  patchEvent,
  type GoogleEventWrite,
} from "@/lib/google/calendar";
import { CalendarNotConnectedError, CalendarReconnectError } from "@/lib/google/token";
import { getWorkCalendarId, hasCalendarConnection } from "@/lib/google/connection";

// Google Calendar write-back for /work sessions.
// See docs/features/schedule-accuracy.md, "Part 3: /work write-back".
//
// The session always wins: callers save to Mongo first, then call in here.
// Nothing in this file throws to its caller — a Google failure marks the
// session "pending" and a later GET /api/work/sessions retries it.
//
// /work isolation: this file imports only lib/google/* from outside /work.

const CALL_TIMEOUT_MS = 3000;
const RUNNING_PLACEHOLDER_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 3;
const RETRY_BATCH = 5;

type SessionDoc = Pick<
  IWorkSession,
  | "_id" | "label" | "notes" | "isBreak" | "startTime" | "endTime" | "timeZone"
  | "googleCalendarId" | "googleCalendarEventId" | "calendarSyncAttempts"
>;

function eventBody(s: SessionDoc, now: Date): GoogleEventWrite {
  // Google needs an end time; a running session gets a placeholder that /stop
  // later replaces with the real end.
  const end = s.endTime ?? new Date(Math.max(s.startTime.getTime() + RUNNING_PLACEHOLDER_MS, now.getTime()));
  return {
    summary: s.label,
    description: s.notes ?? "",
    start: { dateTime: s.startTime.toISOString(), timeZone: s.timeZone },
    end: { dateTime: end.toISOString(), timeZone: s.timeZone },
    // Lets schedule accuracy skip events Be One wrote (lib/calendar/sync.ts).
    extendedProperties: { private: { beOneSource: "work", beOneSessionId: String(s._id) } },
    // No phone notification for an event that's already started.
    reminders: { useDefault: false },
  };
}

async function setState(id: unknown, set: Record<string, unknown>) {
  await WorkSession.updateOne({ _id: id }, { $set: set });
}

/**
 * Brings one session's Google event in line with the session:
 *   - has an event, now a break      → delete it
 *   - has an event                   → patch it (in the calendar it was created in)
 *   - no event, write-back on, work  → create it in the current work calendar
 *   - no event, write-back off       → nothing
 * Idempotent, so every route (and the retry sweep) calls the same function.
 */
export async function syncSessionToCalendar(userId: string, sessionId: unknown): Promise<void> {
  const s = await WorkSession.findOne({ _id: sessionId, userId }).lean<SessionDoc>();
  if (!s) return;

  try {
    const signal = AbortSignal.timeout(CALL_TIMEOUT_MS);
    const now = new Date();

    if (s.googleCalendarId && s.googleCalendarEventId) {
      if (s.isBreak) {
        await deleteEvent(userId, s.googleCalendarId, s.googleCalendarEventId, signal);
        await setState(s._id, {
          googleCalendarId: null, googleCalendarEventId: null, calendarSyncState: null, calendarSyncAttempts: 0,
        });
        return;
      }
      await patchEvent(userId, s.googleCalendarId, s.googleCalendarEventId, eventBody(s, now), signal);
      await setState(s._id, { calendarSyncState: "synced", calendarSyncAttempts: 0 });
      return;
    }

    if (s.isBreak) {
      await setState(s._id, { calendarSyncState: null });
      return;
    }

    const calendarId = await getWorkCalendarId(userId);
    if (!calendarId) {
      await setState(s._id, { calendarSyncState: null });
      return;
    }

    const { id: eventId } = await insertEvent(userId, calendarId, eventBody(s, now), signal);
    // Claim the slot only if no concurrent call already did; if we lost, our
    // event is a duplicate and gets removed.
    const claimed = await WorkSession.updateOne(
      { _id: s._id, googleCalendarEventId: null },
      { $set: { googleCalendarId: calendarId, googleCalendarEventId: eventId, calendarSyncState: "synced", calendarSyncAttempts: 0 } }
    );
    if (claimed.modifiedCount === 0) {
      await deleteEvent(userId, calendarId, eventId).catch(() => {});
    }
  } catch (err) {
    await recordFailure(userId, s, err);
  }
}

async function recordFailure(userId: string, s: SessionDoc, err: unknown) {
  try {
    if (err instanceof CalendarReconnectError || err instanceof CalendarNotConnectedError) {
      // Disconnected entirely and nothing written yet: write-back is simply off.
      if (!s.googleCalendarEventId && !(await hasCalendarConnection(userId))) {
        await setState(s._id, { calendarSyncState: null });
        return;
      }
      // Waiting on a reconnect — don't burn retry attempts.
      await setState(s._id, { calendarSyncState: "pending" });
      return;
    }
    const attempts = (s.calendarSyncAttempts ?? 0) + 1;
    console.log("[work-calendar] sync failed — session:", String(s._id), "attempt:", attempts, String(err));
    await setState(s._id, {
      calendarSyncState: attempts >= MAX_ATTEMPTS ? "failed" : "pending",
      calendarSyncAttempts: attempts,
    });
  } catch (inner) {
    console.log("[work-calendar] could not record failure:", String(inner));
  }
}

/** Sync several sessions in parallel (e.g. the stopped + started pair). */
export async function syncSessionsToCalendar(userId: string, sessionIds: unknown[]): Promise<void> {
  await Promise.all(sessionIds.filter(Boolean).map((id) => syncSessionToCalendar(userId, id)));
}

/** Retry a few pending sessions. Called from GET /api/work/sessions. */
export async function retryPendingCalendarSyncs(userId: string): Promise<void> {
  try {
    const pending = await WorkSession.find({ userId, calendarSyncState: "pending" })
      .sort({ startTime: -1 })
      .limit(RETRY_BATCH)
      .select("_id")
      .lean<{ _id: unknown }[]>();
    if (pending.length) await syncSessionsToCalendar(userId, pending.map((p) => p._id));
  } catch (err) {
    console.log("[work-calendar] retry sweep failed:", String(err));
  }
}

/**
 * After a session is deleted from Mongo. If Google's delete fails the event is
 * orphaned — accepted in v1 (it's a visible block that can be deleted by hand).
 */
export async function deleteSessionEvent(
  userId: string,
  s: { _id: unknown; googleCalendarId?: string | null; googleCalendarEventId?: string | null }
): Promise<void> {
  if (!s.googleCalendarId || !s.googleCalendarEventId) return;
  try {
    await deleteEvent(userId, s.googleCalendarId, s.googleCalendarEventId, AbortSignal.timeout(CALL_TIMEOUT_MS));
  } catch (err) {
    console.log("[work-calendar] delete failed, event orphaned — session:", String(s._id), String(err));
  }
}
