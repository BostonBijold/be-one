import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { listCalendars } from "@/lib/google/calendar";
import { calendarErrorResponse } from "@/lib/google/connection";

export const dynamic = "force-dynamic";

// GET /api/calendar/calendars — the user's Google calendar list, for the
// Profile pickers. `writable` = owner/writer access.
export async function GET() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    return NextResponse.json({ calendars: await listCalendars(userId) });
  } catch (err) {
    return calendarErrorResponse(err);
  }
}
