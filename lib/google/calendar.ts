import { getGoogleAccessToken } from "@/lib/google/token";

// Thin fetch wrapper around the Google Calendar v3 REST API — deliberately not
// the `googleapis` package (large, and we need only a handful of calls).
// Phase 1 has only the calendar list; event calls arrive with Phase 2/3.
// See docs/features/schedule-accuracy.md.

const BASE = "https://www.googleapis.com/calendar/v3";

export class GoogleCalendarApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = "GoogleCalendarApiError";
  }
}

/** Authorized request; on a 401 it forces one token refresh and retries. */
export async function googleCalendarFetch(userId: string, path: string, init: RequestInit = {}): Promise<Response> {
  const send = (token: string) =>
    fetch(`${BASE}${path}`, {
      ...init,
      headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` },
      cache: "no-store",
    });

  let res = await send(await getGoogleAccessToken(userId));
  if (res.status === 401) {
    res = await send(await getGoogleAccessToken(userId, { forceRefresh: true }));
  }
  return res;
}

async function readJson<T>(res: Response, what: string): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new GoogleCalendarApiError(res.status, `${what} failed (${res.status}): ${body?.error?.message ?? res.statusText}`);
  }
  return (await res.json()) as T;
}

export interface GoogleCalendar {
  id: string;
  summary: string;
  primary: boolean;
  writable: boolean;
  backgroundColor: string | null;
}

interface CalendarListResponse {
  items?: {
    id: string;
    summary?: string;
    summaryOverride?: string;
    primary?: boolean;
    accessRole?: "freeBusyReader" | "reader" | "writer" | "owner";
    backgroundColor?: string;
  }[];
  nextPageToken?: string;
}

/** The subset of a Google event resource schedule accuracy reads. */
export interface GoogleEvent {
  id: string;
  status?: "confirmed" | "tentative" | "cancelled";
  summary?: string;
  recurringEventId?: string;
  eventType?: string;
  start?: { dateTime?: string; date?: string; timeZone?: string };
  end?: { dateTime?: string; date?: string; timeZone?: string };
  // Present on (often minimal) cancelled instances of a recurring series.
  originalStartTime?: { dateTime?: string; date?: string };
  attendees?: { self?: boolean; responseStatus?: string }[];
  extendedProperties?: { private?: Record<string, string> };
}

interface EventsListResponse {
  items?: GoogleEvent[];
  nextPageToken?: string;
}

/**
 * Every occurrence in [timeMin, timeMax), with recurring series expanded into
 * single instances and cancelled instances included (showDeleted). Event types
 * are filtered by the caller — Google's eventTypes param is avoided because
 * minimal cancelled instances may not carry an eventType.
 */
export async function listEvents(
  userId: string,
  calendarId: string,
  window: { timeMin: Date; timeMax: Date }
): Promise<GoogleEvent[]> {
  const out: GoogleEvent[] = [];
  let pageToken: string | undefined;
  do {
    const qs = new URLSearchParams({
      singleEvents: "true",
      showDeleted: "true",
      timeMin: window.timeMin.toISOString(),
      timeMax: window.timeMax.toISOString(),
      maxResults: "2500",
    });
    if (pageToken) qs.set("pageToken", pageToken);
    const data = await readJson<EventsListResponse>(
      await googleCalendarFetch(userId, `/calendars/${encodeURIComponent(calendarId)}/events?${qs}`),
      "Events list"
    );
    out.push(...(data.items ?? []));
    pageToken = data.nextPageToken;
  } while (pageToken);
  return out;
}

/** Body for events Be One writes (/work sessions). */
export interface GoogleEventWrite {
  summary: string;
  description: string;
  // dateTime may omit the offset when timeZone is given (required for recurring events).
  start: { dateTime: string; timeZone: string };
  end: { dateTime: string; timeZone: string };
  recurrence?: string[];
  extendedProperties: { private: Record<string, string> };
  reminders: { useDefault: boolean };
}

const eventsPath = (calendarId: string, eventId?: string) =>
  `/calendars/${encodeURIComponent(calendarId)}/events${eventId ? `/${encodeURIComponent(eventId)}` : ""}`;

export async function insertEvent(
  userId: string, calendarId: string, body: GoogleEventWrite, signal?: AbortSignal
): Promise<{ id: string }> {
  return readJson<{ id: string }>(
    await googleCalendarFetch(userId, eventsPath(calendarId), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    }),
    "Event insert"
  );
}

export async function patchEvent(
  userId: string, calendarId: string, eventId: string, body: Partial<GoogleEventWrite>, signal?: AbortSignal
): Promise<void> {
  await readJson<unknown>(
    await googleCalendarFetch(userId, eventsPath(calendarId, eventId), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    }),
    "Event patch"
  );
}

/** Deletes an event; already-gone (404/410) counts as success. */
export async function deleteEvent(userId: string, calendarId: string, eventId: string, signal?: AbortSignal): Promise<void> {
  const res = await googleCalendarFetch(userId, eventsPath(calendarId, eventId), { method: "DELETE", signal });
  if (res.ok || res.status === 404 || res.status === 410) return;
  await readJson<unknown>(res, "Event delete");
}

export async function listCalendars(userId: string): Promise<GoogleCalendar[]> {
  const out: GoogleCalendar[] = [];
  let pageToken: string | undefined;
  do {
    const qs = new URLSearchParams({ maxResults: "250", minAccessRole: "reader" });
    if (pageToken) qs.set("pageToken", pageToken);
    const data = await readJson<CalendarListResponse>(
      await googleCalendarFetch(userId, `/users/me/calendarList?${qs}`),
      "Calendar list"
    );
    for (const c of data.items ?? []) {
      out.push({
        id: c.id,
        summary: c.summaryOverride ?? c.summary ?? c.id,
        primary: !!c.primary,
        writable: c.accessRole === "owner" || c.accessRole === "writer",
        backgroundColor: c.backgroundColor ?? null,
      });
    }
    pageToken = data.nextPageToken;
  } while (pageToken);

  // Primary first, then alphabetical.
  return out.sort((a, b) => Number(b.primary) - Number(a.primary) || a.summary.localeCompare(b.summary));
}
