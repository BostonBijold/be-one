"use client";

import { useCallback, useEffect, useState } from "react";

// One fetch of the selected day's Google Calendar events, shared by the Today
// view's DayTimeline and EventsSection. See docs/features/schedule-accuracy.md.

export type EventMark = "yes" | "no" | "cancelled";

export interface DayEvent {
  calendarId: string;
  googleEventId: string;
  title: string;
  start: string;
  end: string;
  isRepeatable: boolean;
  status: "confirmed" | "tentative" | "cancelled";
  mark: EventMark | null;
  markable: boolean;
  removed: boolean;
}

export interface CalendarDayData {
  connected: boolean;
  needsReconnect: boolean;
  syncError: boolean;
  events: DayEvent[];
}

export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export const eventKey = (e: Pick<DayEvent, "calendarId" | "googleEventId">) => `${e.calendarId}:${e.googleEventId}`;

export function useCalendarDay(selectedDate: string) {
  const [data, setData] = useState<CalendarDayData | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [pendingKey, setPendingKey] = useState<string | null>(null);

  const load = useCallback(
    async (refresh = false) => {
      const qs = new URLSearchParams({ date: selectedDate, tz: browserTimeZone() });
      if (refresh) qs.set("refresh", "1");
      const r = await fetch(`/api/calendar/events?${qs}`);
      if (!r.ok) return null;
      return (await r.json()) as CalendarDayData;
    },
    [selectedDate]
  );

  useEffect(() => {
    let cancelled = false;
    setData(null);
    load()
      .then((d) => { if (!cancelled) setData(d); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [load]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const d = await load(true);
      if (d) setData(d);
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  /** Tapping the active mark clears it. Optimistic, reverted on failure. */
  const setMark = useCallback(async (ev: DayEvent, value: EventMark) => {
    const next = ev.mark === value ? null : value;
    const key = eventKey(ev);
    const apply = (mark: EventMark | null) =>
      setData((d) => (d ? { ...d, events: d.events.map((e) => (eventKey(e) === key ? { ...e, mark } : e)) } : d));
    apply(next);
    setPendingKey(key);
    try {
      const r = await fetch("/api/calendar/events/mark", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ calendarId: ev.calendarId, googleEventId: ev.googleEventId, mark: next }),
      });
      if (!r.ok) apply(ev.mark);
    } catch {
      apply(ev.mark);
    } finally {
      setPendingKey(null);
    }
  }, []);

  return { data, refreshing, refresh, setMark, pendingKey };
}
