import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getCalendarStatus } from "@/lib/google/connection";
import { CalendarNotConnectedError, CalendarReconnectError } from "@/lib/google/token";
import { syncCalendarEvents } from "@/lib/calendar/sync";
import { getDayEvents } from "@/lib/calendar/events";
import { reconcileRoutineEvents } from "@/lib/calendar/routine-sync";
import { isDateString, isValidTimeZone } from "@/lib/calendar/dates";

export const dynamic = "force-dynamic";

// GET /api/calendar/events?date=YYYY-MM-DD&tz=<IANA>[&refresh=1]
// Syncs from Google if the cache is stale (2-minute throttle; refresh=1 forces),
// then returns that day's events with their marks. A failed sync still serves
// the cache. See docs/features/schedule-accuracy.md, "Events API".
export async function GET(req: NextRequest) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const date = req.nextUrl.searchParams.get("date");
  const tz = req.nextUrl.searchParams.get("tz");
  if (!isDateString(date)) return NextResponse.json({ error: "date must be YYYY-MM-DD" }, { status: 400 });
  if (!isValidTimeZone(tz)) return NextResponse.json({ error: "tz must be an IANA time zone" }, { status: 400 });

  const status = await getCalendarStatus(userId);
  if (!status.connected && !status.needsReconnect) {
    return NextResponse.json({ connected: false, needsReconnect: false, syncError: false, events: [] });
  }

  let needsReconnect = status.needsReconnect;
  let syncError = false;
  if (!needsReconnect) {
    try {
      const result = await syncCalendarEvents(userId, tz, { force: req.nextUrl.searchParams.get("refresh") === "1" });
      syncError = result.failedCalendars.length > 0;
      // Push routine changes to Google (DB-only no-op when nothing changed).
      await reconcileRoutineEvents(userId, tz);
    } catch (err) {
      if (err instanceof CalendarReconnectError || err instanceof CalendarNotConnectedError) {
        needsReconnect = true;
      } else {
        console.log("[calendar] sync failed —", String(err));
        syncError = true;
      }
    }
  }

  const events = await getDayEvents(userId, date);
  return NextResponse.json({ connected: true, needsReconnect, syncError, events });
}
