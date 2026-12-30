"use client";

import Link from "next/link";
import { Repeat, AlertTriangle } from "lucide-react";
import { eventKey, type CalendarDayData, type DayEvent, type EventMark } from "@/lib/useCalendarDay";

// Today-view Events section: the selected day's Google Calendar events, each
// marked Yes / No / Cancelled. Data comes from useCalendarDay in RoutinesView
// (shared with DayTimeline). Renders nothing unless Calendar is connected.
// See docs/features/schedule-accuracy.md, "Today view".

interface Props {
  data: CalendarDayData | null;
  refreshing: boolean;
  pendingKey: string | null;
  onRefresh: () => void;
  onMark: (ev: DayEvent, value: EventMark) => void;
}

const MARK_OPTIONS: { value: EventMark; label: string; active: string }[] = [
  { value: "yes", label: "Yes", active: "bg-olive text-bg border-olive" },
  { value: "no", label: "No", active: "bg-burgundy text-text border-burgundy" },
  { value: "cancelled", label: "Cancelled", active: "bg-blue-muted text-text border-blue-muted" },
];

const BORDER_BY_MARK: Record<EventMark, string> = {
  yes: "border-l-[3px] border-l-olive",
  no: "border-l-[3px] border-l-burgundy",
  cancelled: "border-l-[3px] border-l-blue-muted",
};

function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export default function EventsSection({ data, refreshing, pendingKey, onRefresh, onMark }: Props) {
  if (!data || (!data.connected && !data.needsReconnect)) return null;

  if (data.needsReconnect) {
    return (
      <div className="mt-10">
        <Link
          href="/profile"
          className="flex items-center gap-3 rounded-card bg-card border border-tobacco/30 px-4 py-3 min-h-[44px] hover:bg-card-hover transition-colors"
        >
          <AlertTriangle size={16} className="text-tobacco flex-shrink-0" />
          <span className="font-body text-sm text-text flex-1">Google Calendar disconnected</span>
          <span className="font-body text-caption text-tobacco">Reconnect</span>
        </Link>
      </div>
    );
  }

  if (data.events.length === 0) return null;

  const scoreable = data.events.filter((e) => e.status !== "cancelled");
  const markedCount = scoreable.filter((e) => e.mark).length;
  const now = Date.now();

  return (
    <div className="mt-10">
      <div className="flex items-center gap-3 mb-4">
        <span className="t-label">
          Events{scoreable.length > 0 ? ` · ${markedCount}/${scoreable.length}` : ""}
        </span>
        <div className="flex-1 h-px bg-border" />
        <button
          onClick={onRefresh}
          disabled={refreshing}
          className="font-body text-caption text-muted hover:text-text transition-colors disabled:text-dim"
        >
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      {data.syncError && (
        <p className="t-meta mb-3">Couldn&apos;t reach one of your calendars. Showing the last sync.</p>
      )}

      <div className="space-y-2">
        {data.events.map((ev) => {
          const key = eventKey(ev);
          const googleCancelled = ev.status === "cancelled";
          const isFuture = new Date(ev.start).getTime() > now;
          return (
            <div key={key} className={`rounded-card bg-card px-4 py-3 ${ev.mark ? BORDER_BY_MARK[ev.mark] : ""}`}>
              <div className="flex items-baseline gap-3">
                <span className="font-body tabular-nums text-caption text-muted flex-shrink-0 w-[4.5rem]">
                  {fmtTime(ev.start)}
                </span>
                <p className={`font-body text-sm leading-tight flex-1 min-w-0 ${googleCancelled ? "text-dim line-through" : "text-text"}`}>
                  {ev.title}
                </p>
                {ev.isRepeatable && (
                  <Repeat size={13} className="text-muted flex-shrink-0 self-center" aria-label="Repeating event" />
                )}
              </div>

              {googleCancelled ? (
                <p className="t-meta mt-1 pl-[5.25rem]">Cancelled in Google</p>
              ) : (
                <>
                  <div className="flex gap-2 mt-3" role="group" aria-label={`Did you keep ${ev.title}?`}>
                    {MARK_OPTIONS.map((opt) => {
                      const active = ev.mark === opt.value;
                      return (
                        <button
                          key={opt.value}
                          onClick={() => onMark(ev, opt.value)}
                          disabled={!ev.markable || pendingKey === key}
                          aria-pressed={active}
                          className={`flex-1 min-h-[44px] rounded-lg border font-body text-sm transition-colors ${
                            active
                              ? opt.active
                              : ev.markable
                                ? "border-border text-muted hover:bg-card-hover hover:text-text"
                                : "border-border text-dim"
                          } disabled:cursor-default`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  {!ev.markable && (
                    <p className="t-meta mt-2">
                      {ev.removed ? "No longer in your tracked calendars" : isFuture ? "Can mark after it starts" : "Marking window closed"}
                    </p>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
