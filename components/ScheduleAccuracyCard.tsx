"use client";

import { useEffect, useState } from "react";

// Analytics card: this week's schedule accuracy (Yes ÷ (Yes + No), repeatable
// events only) next to last week's. Monday–Sunday regardless of the 7d/30d
// toggle. Renders nothing unless Google Calendar is connected.
// See docs/features/schedule-accuracy.md, "Analytics".

interface Week {
  weekStart: string;
  yes: number;
  no: number;
  cancelled: number;
  unmarked: number;
  pct: number | null;
}

interface AccuracyResponse {
  connected: boolean;
  needsReconnect?: boolean;
  thisWeek?: Week;
  lastWeek?: Week;
}

function browserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export default function ScheduleAccuracyCard() {
  const [data, setData] = useState<AccuracyResponse | null>(null);

  useEffect(() => {
    fetch(`/api/calendar/accuracy?tz=${encodeURIComponent(browserTimeZone())}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: AccuracyResponse | null) => setData(d))
      .catch(() => {});
  }, []);

  if (!data?.connected || !data.thisWeek || !data.lastWeek) return null;
  const { thisWeek, lastWeek } = data;
  const delta = thisWeek.pct !== null && lastWeek.pct !== null ? thisWeek.pct - lastWeek.pct : null;

  return (
    <section className="mb-10">
      <p className="t-label mb-3">Schedule Accuracy</p>
      <div className="bg-card rounded-card px-4 py-4">
        <div className="flex items-end gap-6">
          <div>
            <p className="t-meta mb-1">This week</p>
            <p className="font-mono text-3xl text-text leading-none">
              {thisWeek.pct === null ? "—" : `${thisWeek.pct}%`}
            </p>
          </div>
          <div>
            <p className="t-meta mb-1">Last week</p>
            <p className="font-mono text-xl text-muted leading-none">
              {lastWeek.pct === null ? "—" : `${lastWeek.pct}%`}
            </p>
          </div>
          {delta !== null && delta !== 0 && (
            <p className={`font-mono text-sm ml-auto ${delta > 0 ? "text-olive-light" : "text-tobacco"}`}>
              {delta > 0 ? "+" : ""}{delta}
            </p>
          )}
        </div>

        <p className="font-body tabular-nums text-caption text-muted mt-4">
          {thisWeek.yes} kept · {thisWeek.no} missed · {thisWeek.cancelled} cancelled
          {thisWeek.unmarked > 0 && <span className="text-dim"> · {thisWeek.unmarked} unmarked</span>}
        </p>
        <p className="t-meta mt-1">Repeating events only. Cancelled events don&apos;t count.</p>
        {data.needsReconnect && (
          <p className="font-body text-caption text-tobacco mt-2">Calendar disconnected — reconnect in Profile to keep this current.</p>
        )}
      </div>
    </section>
  );
}
