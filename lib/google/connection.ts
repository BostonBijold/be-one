import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongoose";
import CalendarConnection from "@/models/CalendarConnection";
import {
  CalendarNotConnectedError,
  CalendarReconnectError,
  getGoogleAccount,
  hasCalendarScope,
  revokeCalendarGrant,
} from "@/lib/google/token";
import { GoogleCalendarApiError } from "@/lib/google/calendar";

export interface CalendarStatus {
  eligible: boolean;        // has a linked Google account (email/password-only users: false)
  connected: boolean;       // Calendar scopes granted + connection settings exist
  needsReconnect: boolean;
  googleEmail: string | null;
  readCalendarIds: string[];
  workCalendarId: string | null;
}

const NOT_ELIGIBLE: CalendarStatus = {
  eligible: false,
  connected: false,
  needsReconnect: false,
  googleEmail: null,
  readCalendarIds: [],
  workCalendarId: null,
};

export async function getCalendarStatus(userId: string): Promise<CalendarStatus> {
  const account = await getGoogleAccount(userId);
  if (!account) return NOT_ELIGIBLE;

  await connectDB();
  const conn = await CalendarConnection.findOne({ userId }).lean<{
    googleEmail: string;
    readCalendarIds: string[];
    workCalendarId: string | null;
    needsReconnect: boolean;
  }>();
  const granted = hasCalendarScope(account.scope);

  return {
    eligible: true,
    connected: granted && !!conn,
    needsReconnect: !!conn && (conn.needsReconnect || !granted),
    googleEmail: conn?.googleEmail ?? null,
    readCalendarIds: conn?.readCalendarIds ?? [],
    workCalendarId: conn?.workCalendarId ?? null,
  };
}

/** Revoke at Google, strip tokens, drop settings. Event-mark history (Phase 2) is kept. */
export async function disconnectCalendar(userId: string): Promise<void> {
  await revokeCalendarGrant(userId);
  await connectDB();
  await CalendarConnection.deleteOne({ userId });
}

/** Maps calendar-layer errors to API responses; rethrows anything else. */
export function calendarErrorResponse(err: unknown): NextResponse {
  if (err instanceof CalendarReconnectError) {
    return NextResponse.json({ error: "reconnect_required" }, { status: 409 });
  }
  if (err instanceof CalendarNotConnectedError) {
    return NextResponse.json({ error: "not_connected" }, { status: 409 });
  }
  if (err instanceof GoogleCalendarApiError) {
    console.log("[calendar] Google API error —", err.message);
    return NextResponse.json({ error: "google_error" }, { status: 502 });
  }
  throw err;
}
