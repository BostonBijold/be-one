import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getCalendarStatus } from "@/lib/google/connection";
import { syncCalendarEvents } from "@/lib/calendar/sync";
import { getAccuracy } from "@/lib/calendar/events";
import { isValidTimeZone } from "@/lib/calendar/dates";

export const dynamic = "force-dynamic";

// GET /api/calendar/accuracy?tz=<IANA>
// This week's and last week's schedule accuracy (Monday–Sunday): Yes ÷ (Yes + No)
// over repeatable events, plus cancelled and unmarked counts.
export async function GET(req: NextRequest) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const tz = req.nextUrl.searchParams.get("tz");
  if (!isValidTimeZone(tz)) return NextResponse.json({ error: "tz must be an IANA time zone" }, { status: 400 });

  const status = await getCalendarStatus(userId);
  if (!status.connected && !status.needsReconnect) {
    return NextResponse.json({ connected: false });
  }

  // Refresh the cache (throttled) so the unmarked count is current; a failure
  // just means the count comes from the last good sync.
  if (!status.needsReconnect) {
    try {
      await syncCalendarEvents(userId, tz);
    } catch (err) {
      console.log("[calendar] accuracy sync failed —", String(err));
    }
  }

  return NextResponse.json({ connected: true, needsReconnect: status.needsReconnect, ...(await getAccuracy(userId, tz)) });
}
