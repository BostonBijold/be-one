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
