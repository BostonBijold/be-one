import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { connectDB } from "@/lib/mongoose";
import CalendarEvent from "@/models/CalendarEvent";
import EventMark from "@/models/EventMark";
import { isWithinMarkWindow } from "@/lib/calendar/events";

export const dynamic = "force-dynamic";

const MARKS = new Set(["yes", "no", "cancelled"]);

// PUT /api/calendar/events/mark — body: { calendarId, googleEventId, mark: "yes"|"no"|"cancelled"|null }
// Marks are allowed from the event's start until 7 days after it. The title
// and scheduled time are snapshotted from the cache so later Google edits never
// rewrite history. null clears the mark.
export async function PUT(req: NextRequest) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const { calendarId, googleEventId, mark } = body;
  if (typeof calendarId !== "string" || typeof googleEventId !== "string" || !calendarId || !googleEventId) {
    return NextResponse.json({ error: "calendarId and googleEventId are required" }, { status: 400 });
  }
  if (mark !== null && (typeof mark !== "string" || !MARKS.has(mark))) {
    return NextResponse.json({ error: "mark must be yes, no, cancelled, or null" }, { status: 400 });
  }

  await connectDB();
  const event = await CalendarEvent.findOne({ userId, calendarId, googleEventId }).lean<{
    recurringEventId: string | null; isRepeatable: boolean; title: string;
    start: Date; end: Date; date: string; status: string;
  }>();
  if (!event) return NextResponse.json({ error: "Event not found" }, { status: 404 });
  if (event.status === "cancelled") {
    return NextResponse.json({ error: "Cancelled in Google" }, { status: 400 });
  }
  if (!isWithinMarkWindow(event.start)) {
    return NextResponse.json({ error: "outside_window" }, { status: 400 });
  }

  if (mark === null) {
    await EventMark.deleteOne({ userId, calendarId, googleEventId });
    return NextResponse.json({ mark: null });
  }

  await EventMark.updateOne(
    { userId, calendarId, googleEventId },
    {
      $set: {
        recurringEventId: event.recurringEventId,
        isRepeatable: event.isRepeatable,
        title: event.title,
        scheduledStart: event.start,
        scheduledEnd: event.end,
        date: event.date,
        mark,
        markedAt: new Date(),
      },
    },
    { upsert: true }
  );
  return NextResponse.json({ mark });
}
