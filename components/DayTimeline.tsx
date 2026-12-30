"use client";

import { useMemo, useState } from "react";
import type { GroupCardGroup } from "@/components/RoutineGroupCard";
import type { CalendarDayData } from "@/lib/useCalendarDay";
import { hhmmToMinutes, plannedMinutesOn } from "@/lib/routine-plan";

// Today-view "Day Plan": routine blocks (left lane) and Google Calendar events
// (right lane) on one hour-by-hour strip, so you can see how the morning
// routine lines up with a 5–6am event. Events that overlap a routine are
// flagged. Planned times only — routine start + projected minutes for the
// selected weekday (lib/routine-plan.ts, the same rule the Google write-back
// uses). Renders nothing unless Google Calendar is connected.
// See docs/features/schedule-accuracy.md, "Day timeline".

interface Props {
  groups: GroupCardGroup[]; // routine groups only (no Habits group)
  selectedDate: string;
  today: string;
  calendar: CalendarDayData | null;
}

interface Block {
  id: string;
  title: string;
  start: number; // minutes from the selected day's local midnight
  end: number;
  overlaps: string[]; // titles of blocks in the other lane it collides with
  col: number;
  cols: number;
}

const PX_PER_MIN = 0.9;
const MIN_BLOCK_PX = 22;
const GUTTER = 48;
const DAY_MIN = 24 * 60;

function fmtClock(minutes: number) {
  const d = new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60);
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function fmtHour(minutes: number) {
  const d = new Date(2000, 0, 1, Math.floor(minutes / 60) % 24, 0);
  return d.toLocaleTimeString([], { hour: "numeric" });
}

/** Side-by-side columns for overlapping blocks within one lane. */
function layoutColumns(blocks: Block[]) {
  const sorted = [...blocks].sort((a, b) => a.start - b.start || b.end - a.end);
  let cluster: Block[] = [];
  let colEnds: number[] = [];
  let clusterEnd = -1;
  const flush = () => {
    for (const b of cluster) b.cols = colEnds.length;
    cluster = [];
    colEnds = [];
  };
  for (const b of sorted) {
    if (b.start >= clusterEnd) {
      flush();
      clusterEnd = -1;
    }
    let col = colEnds.findIndex((end) => end <= b.start);
    if (col === -1) {
      col = colEnds.length;
      colEnds.push(b.end);
    } else {
      colEnds[col] = b.end;
    }
    b.col = col;
    cluster.push(b);
    clusterEnd = Math.max(clusterEnd, b.end);
  }
  flush();
  return sorted;
}

export default function DayTimeline({ groups, selectedDate, today, calendar }: Props) {
  const [open, setOpen] = useState(true);

  const layout = useMemo(() => {
    const routines: Block[] = groups
      .filter((g) => g.startTime)
      .map((g) => {
        const start = hhmmToMinutes(g.startTime!);
        const minutes = plannedMinutesOn(g.items, selectedDate);
        return { id: g._id, title: g.name, start, end: Math.min(start + minutes, DAY_MIN), overlaps: [], col: 0, cols: 1 };
      })
      .filter((b) => b.end > b.start);

    const dayStart = new Date(`${selectedDate}T00:00:00`).getTime();
    const events: Block[] = (calendar?.events ?? [])
      .filter((e) => e.status !== "cancelled" && !e.removed)
      .map((e) => ({
        id: `${e.calendarId}:${e.googleEventId}`,
        title: e.title,
        start: Math.max(0, Math.round((new Date(e.start).getTime() - dayStart) / 60000)),
        end: Math.min(DAY_MIN, Math.round((new Date(e.end).getTime() - dayStart) / 60000)),
        overlaps: [],
        col: 0,
        cols: 1,
      }))
      .filter((b) => b.end > b.start);

    for (const ev of events) {
      for (const r of routines) {
        if (ev.start < r.end && ev.end > r.start) {
          ev.overlaps.push(r.title);
          r.overlaps.push(ev.title);
        }
      }
    }

    const all = [...routines, ...events];
    if (all.length === 0) return null;
    const rangeStart = Math.floor(Math.min(...all.map((b) => b.start)) / 60) * 60;
    let rangeEnd = Math.ceil(Math.max(...all.map((b) => b.end)) / 60) * 60;
    if (rangeEnd - rangeStart < 180) rangeEnd = Math.min(DAY_MIN, rangeStart + 180);

    return {
      routines: layoutColumns(routines),
      events: layoutColumns(events),
      rangeStart,
      rangeEnd,
      overlapCount: events.filter((e) => e.overlaps.length > 0).length,
    };
  }, [groups, selectedDate, calendar]);

  if (!calendar?.connected || calendar.needsReconnect || !layout) return null;

  const { rangeStart, rangeEnd } = layout;
  const height = (rangeEnd - rangeStart) * PX_PER_MIN;
  const hours: number[] = [];
  for (let m = rangeStart; m <= rangeEnd; m += 60) hours.push(m);

  const nowDate = new Date();
  const nowMin = nowDate.getHours() * 60 + nowDate.getMinutes();
  const showNow = selectedDate === today && nowMin >= rangeStart && nowMin <= rangeEnd;

  const laneWidth = `((100% - ${GUTTER}px) / 2)`;
  const blockStyle = (b: Block, lane: 0 | 1) => {
    const top = (b.start - rangeStart) * PX_PER_MIN;
    const h = Math.max((b.end - b.start) * PX_PER_MIN, MIN_BLOCK_PX);
    const colWidth = `(${laneWidth} / ${b.cols})`;
    return {
      top,
      height: h,
      left: `calc(${GUTTER}px + ${lane} * ${laneWidth} + ${b.col} * ${colWidth} + 2px)`,
      width: `calc(${colWidth} - 4px)`,
    };
  };

  return (
    <section className="mb-8">
      <div className="flex items-center gap-3 mb-3">
        <span className="t-label">Day Plan</span>
        {layout.overlapCount > 0 && (
          <span className="font-body tabular-nums text-micro text-tobacco">
            {layout.overlapCount} overlap{layout.overlapCount === 1 ? "" : "s"}
          </span>
        )}
        <div className="flex-1 h-px bg-border" />
        <button
          onClick={() => setOpen((o) => !o)}
          className="font-body text-caption text-muted hover:text-text transition-colors min-h-[44px] px-1"
          aria-expanded={open}
        >
          {open ? "Hide" : "Show"}
        </button>
      </div>

      {open && (
        <div className="bg-card rounded-card px-2 pt-3 pb-3">
          <div className="flex gap-4 mb-2" style={{ paddingLeft: GUTTER }}>
            <span className="flex items-center gap-1.5 t-meta">
              <span className="w-2.5 h-2.5 rounded-sm bg-olive" aria-hidden /> Routines
            </span>
            <span className="flex items-center gap-1.5 t-meta">
              <span className="w-2.5 h-2.5 rounded-sm bg-blue-light" aria-hidden /> Calendar
            </span>
          </div>

          <div className="relative" style={{ height }}>
            {hours.map((m) => (
              <div key={m} className="absolute left-0 right-0" style={{ top: (m - rangeStart) * PX_PER_MIN }}>
                <span
                  className="absolute -top-2 left-0 font-body tabular-nums text-micro text-dim text-right"
                  style={{ width: GUTTER - 8 }}
                >
                  {fmtHour(m)}
                </span>
                <div className="h-px bg-border" style={{ marginLeft: GUTTER }} />
              </div>
            ))}

            {layout.routines.map((b) => (
              <div
                key={b.id}
                className="absolute rounded-lg bg-card-hover border-l-[3px] border-l-olive px-2 py-1 overflow-hidden"
                style={blockStyle(b, 0)}
                title={`${b.title} · ${fmtClock(b.start)}–${fmtClock(b.end)}`}
              >
                <p className="font-body text-caption text-text leading-tight truncate">{b.title}</p>
                {(b.end - b.start) * PX_PER_MIN >= 36 && (
                  <p className="font-body tabular-nums text-micro text-muted leading-tight truncate">
                    {fmtClock(b.start)}–{fmtClock(b.end)}
                  </p>
                )}
              </div>
            ))}

            {layout.events.map((b) => {
              const clash = b.overlaps.length > 0;
              return (
                <div
                  key={b.id}
                  className={`absolute rounded-lg bg-card-hover border-l-[3px] px-2 py-1 overflow-hidden ${
                    clash ? "border border-tobacco border-l-tobacco" : "border-l-blue-light"
                  }`}
                  style={blockStyle(b, 1)}
                  title={`${b.title} · ${fmtClock(b.start)}–${fmtClock(b.end)}${clash ? ` · overlaps ${b.overlaps.join(", ")}` : ""}`}
                >
                  <p className="font-body text-caption text-text leading-tight truncate">{b.title}</p>
                  {(b.end - b.start) * PX_PER_MIN >= 36 && (
                    <p className={`font-body tabular-nums text-micro leading-tight truncate ${clash ? "text-tobacco" : "text-muted"}`}>
                      {clash ? `Overlaps ${b.overlaps[0]}` : `${fmtClock(b.start)}–${fmtClock(b.end)}`}
                    </p>
                  )}
                </div>
              );
            })}

            {showNow && (
              <div
                className="absolute right-0 h-px bg-burgundy-light pointer-events-none"
                style={{ top: (nowMin - rangeStart) * PX_PER_MIN, left: GUTTER }}
                aria-label="Now"
              />
            )}
          </div>
        </div>
      )}
    </section>
  );
}
