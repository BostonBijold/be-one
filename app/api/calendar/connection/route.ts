import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { isAdmin } from "@/lib/admin";
import { connectDB } from "@/lib/mongoose";
import CalendarConnection from "@/models/CalendarConnection";
import { listCalendars } from "@/lib/google/calendar";
import { calendarErrorResponse, getCalendarStatus } from "@/lib/google/connection";
import { disconnectCalendarFully } from "@/lib/calendar/disconnect";
import { reconcileRoutineEvents } from "@/lib/calendar/routine-sync";
import { isValidTimeZone } from "@/lib/calendar/dates";

export const dynamic = "force-dynamic";

const MAX_READ_CALENDARS = 25;

// GET /api/calendar/connection — connection status + settings.
// See docs/features/schedule-accuracy.md, "Connection API".
export async function GET() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  return NextResponse.json(await getCalendarStatus(userId));
}

// PATCH /api/calendar/connection — body: { readCalendarIds?: string[], workCalendarId?: string | null,
//   routineCalendarId?: string | null, timeZone?: string }
// Ids are checked against the user's live Google calendar list; workCalendarId
// must be writable and is admin-only (it feeds /work, which is admin-only).
export async function PATCH(req: NextRequest) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const set: Record<string, unknown> = {};

  const status = await getCalendarStatus(userId);
  if (!status.connected) return NextResponse.json({ error: "not_connected" }, { status: 409 });

  try {
    const calendars = await listCalendars(userId);
    const byId = new Map(calendars.map((c) => [c.id, c]));

    if (body.readCalendarIds !== undefined) {
      const ids = body.readCalendarIds;
      if (!Array.isArray(ids) || ids.length > MAX_READ_CALENDARS || !ids.every((id) => typeof id === "string")) {
        return NextResponse.json({ error: "readCalendarIds must be an array of calendar ids" }, { status: 400 });
      }
      const unique = Array.from(new Set(ids as string[]));
      if (!unique.every((id) => byId.has(id))) {
        return NextResponse.json({ error: "Unknown calendar id" }, { status: 400 });
      }
      set.readCalendarIds = unique;
    }

    if (body.workCalendarId !== undefined) {
      if (!isAdmin(session?.user?.email)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      const id = body.workCalendarId;
      if (id !== null) {
        if (typeof id !== "string" || !byId.get(id)?.writable) {
          return NextResponse.json({ error: "workCalendarId must be a calendar you can write to" }, { status: 400 });
        }
      }
      set.workCalendarId = id;
    }

    if (body.routineCalendarId !== undefined) {
      const id = body.routineCalendarId;
      if (id !== null && (typeof id !== "string" || !byId.get(id)?.writable)) {
        return NextResponse.json({ error: "routineCalendarId must be a calendar you can write to" }, { status: 400 });
      }
      set.routineCalendarId = id;
    }
  } catch (err) {
    return calendarErrorResponse(err);
  }

  if (Object.keys(set).length === 0) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }

  await connectDB();
  await CalendarConnection.updateOne({ userId }, { $set: set });

  // Turning routines on/off or moving them to another calendar takes effect now.
  if (set.routineCalendarId !== undefined) {
    try {
      await reconcileRoutineEvents(userId, isValidTimeZone(body.timeZone) ? body.timeZone : null);
    } catch (err) {
      return calendarErrorResponse(err);
    }
  }
  return NextResponse.json(await getCalendarStatus(userId));
}

// DELETE /api/calendar/connection — revoke at Google, strip tokens, drop settings.
export async function DELETE() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await disconnectCalendarFully(userId);
  return NextResponse.json(await getCalendarStatus(userId));
}
