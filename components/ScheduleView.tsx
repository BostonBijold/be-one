"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, CalendarDays, ListChecks, Repeat, X, Check, ChevronRight } from "lucide-react";
import Header from "@/components/Header";
import DateNav from "@/components/DateNav";
import { useCalendarDay, eventKey, type DayEvent, type EventMark } from "@/lib/useCalendarDay";
import { hhmmToMinutes, plannedMinutesOn, timedItemsOnWeekday, weekdayOf } from "@/lib/routine-plan";
import { isItemVisibleOn } from "@/lib/routine-visibility";
import { gridRange, layoutBlocks, overlaps, type TimedBlock } from "@/lib/schedule-layout";

// The Schedule home (center nav button). Routines and Google Calendar events
// on ONE hour grid — a routine has a Start button (hands off to the Routines
// page's Start Routine session), an event opens "Did you keep it?".
// See docs/features/schedule.md.

export interface ScheduleItem {
  _id: string;
  name: string;
  projectedMinutes: number;
  order: number;
  itemType?: "standard" | "stopwatch" | "checkbox" | "virtue_checkin" | "weekly_review" | "routine_review";
  scheduledDays: number[];
}

export interface ScheduleGroup {
  _id: string;
  name: string;
  timeOfDay: "morning" | "evening" | "custom" | "habit";
  startTime: string | null;
  items: ScheduleItem[];
}

export interface ScheduleLog {
  routineItemId: string;
  state: string;
}

interface Props {
  groups: ScheduleGroup[];
  initialLogs: ScheduleLog[];
  serverToday: string;
  userName: string;
  skipAuth: boolean;
}

type Block =
  | (TimedBlock & { kind: "routine"; group: ScheduleGroup })
  | (TimedBlock & { kind: "event"; event: DayEvent });

const PX_PER_MIN = 1.1;
const GUTTER = 52;
const RESOLVED = new Set(["done", "missed", "rest", "not_applicable"]);

const MARK_OPTIONS: { value: EventMark; label: string; active: string }[] = [
  { value: "yes", label: "Yes", active: "bg-olive text-bg border-olive" },
  { value: "no", label: "No", active: "bg-burgundy text-text border-burgundy" },
  { value: "cancelled", label: "Cancelled", active: "bg-blue-muted text-text border-blue-muted" },
];
const MARK_CHIP: Record<EventMark, { label: string; cls: string }> = {
  yes: { label: "Kept", cls: "bg-olive text-bg border-olive" },
  no: { label: "Missed", cls: "bg-burgundy text-text border-burgundy" },
  cancelled: { label: "Cancelled", cls: "bg-blue-muted text-text border-blue-muted" },
};

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function fmtClock(minutes: number) {
  const d = new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60);
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function fmtHour(minutes: number) {
  const d = new Date(2000, 0, 1, Math.floor(minutes / 60) % 24, 0);
  return d.toLocaleTimeString([], { hour: "numeric" });
}

export default function ScheduleView({ groups, initialLogs, serverToday, userName, skipAuth }: Props) {
  const router = useRouter();
  const [today, setToday] = useState(serverToday);
  const [selectedDate, setSelectedDate] = useState(serverToday);
  const [logs, setLogs] = useState<ScheduleLog[]>(initialLogs);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [nowMin, setNowMin] = useState(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });
  const nowRef = useRef<HTMLDivElement>(null);
  const calendar = useCalendarDay(selectedDate);

  // The server renders in UTC; correct to the browser's local date.
  useEffect(() => {
    const local = localToday();
    if (local !== serverToday) {
      setToday(local);
      setSelectedDate(local);
    }
  }, [serverToday]);

  // Logs for the viewed day (initial props only cover the server's day).
  useEffect(() => {
    let cancelled = false;
    if (selectedDate === serverToday) {
      setLogs(initialLogs);
      return;
    }
    fetch(`/api/routine-logs?date=${selectedDate}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((data: ScheduleLog[]) => { if (!cancelled) setLogs(data); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [selectedDate, serverToday, initialLogs]);

  // Keep the "now" line moving.
  useEffect(() => {
    const tick = () => {
      const d = new Date();
      setNowMin(d.getHours() * 60 + d.getMinutes());
    };
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, []);

  // Land on "now" when viewing today. Deferred a frame: the app layout resets
  // its scroll container to the top on every route change.
  useEffect(() => {
    if (selectedDate !== today) return;
    const id = requestAnimationFrame(() => nowRef.current?.scrollIntoView({ block: "center" }));
    return () => cancelAnimationFrame(id);
  }, [selectedDate, today]);

  const logByItem = useMemo(() => new Map(logs.map((l) => [l.routineItemId, l.state])), [logs]);

  const blocks = useMemo<Block[]>(() => {
    const out: Block[] = [];
    for (const g of groups) {
      if (g.timeOfDay === "habit" || !g.startTime) continue;
      const start = hhmmToMinutes(g.startTime);
      const minutes = plannedMinutesOn(g.items, selectedDate);
      if (minutes <= 0) continue;
      out.push({ kind: "routine", key: `r:${g._id}`, group: g, start, end: Math.min(start + minutes, 24 * 60) });
    }
    const dayStart = new Date(`${selectedDate}T00:00:00`).getTime();
    for (const e of calendar.data?.events ?? []) {
      if (e.removed) continue;
      const start = Math.max(0, Math.round((new Date(e.start).getTime() - dayStart) / 60000));
      const end = Math.min(24 * 60, Math.round((new Date(e.end).getTime() - dayStart) / 60000));
      if (end <= start) continue;
      out.push({ kind: "event", key: `e:${eventKey(e)}`, event: e, start, end });
    }
    return out;
  }, [groups, selectedDate, calendar.data]);

  const placed = useMemo(() => layoutBlocks(blocks), [blocks]);
  const range = useMemo(() => gridRange(blocks), [blocks]);

  // Event ↔ routine collisions (Google-cancelled events don't count).
  const overlapsByKey = useMemo(() => {
    const map = new Map<string, string[]>();
    const routines = blocks.filter((b) => b.kind === "routine");
    for (const b of blocks) {
      if (b.kind !== "event" || b.event.status === "cancelled") continue;
      const hits = routines.filter((r) => overlaps(b, r)).map((r) => (r.kind === "routine" ? r.group.name : ""));
      if (hits.length) map.set(b.key, hits);
    }
    return map;
  }, [blocks]);

  const routineState = useCallback(
    (g: ScheduleGroup) => {
      const visible = g.items.filter((i) => isItemVisibleOn(i, selectedDate));
      const done = visible.filter((i) => logByItem.get(i._id) === "done").length;
      const inProgress = visible.some((i) => ["in_progress", "paused"].includes(logByItem.get(i._id) ?? ""));
      const complete = visible.length > 0 && visible.every((i) => RESOLVED.has(logByItem.get(i._id) ?? ""));
      return { visible, done, total: visible.length, inProgress, complete };
    },
    [logByItem, selectedDate]
  );

  const anytime = groups.filter((g) => g.timeOfDay === "habit" || !g.startTime);
  const isToday = selectedDate === today;
  const startRoutine = (g: ScheduleGroup) => router.push(`/routines?startGroup=${g._id}`);

  const open = blocks.find((b) => b.key === openKey) ?? null;
  const height = (range.end - range.start) * PX_PER_MIN;
  const hours: number[] = [];
  for (let m = range.start; m <= range.end; m += 60) hours.push(m);
  const showNow = isToday && nowMin >= range.start && nowMin <= range.end;
  const overlapCount = overlapsByKey.size;
  const needsReconnect = !!calendar.data?.needsReconnect;
  const calendarConnected = !!calendar.data?.connected;

  return (
    <div className="min-h-dvh bg-bg">
      <div className="mx-auto max-w-mobile px-4 pb-28">
        <Header userName={userName} today={today} skipAuth={skipAuth} />

        <DateNav selectedDate={selectedDate} today={today} maxDaysBack={7} onChange={setSelectedDate} />

        <div className="flex items-center gap-3 mt-2 mb-3">
          <span className="t-label">Schedule</span>
          {overlapCount > 0 && (
            <span className="flex items-center gap-1 font-body tabular-nums text-caption text-text">
              <AlertTriangle size={13} className="text-tobacco" aria-hidden />
              {overlapCount} overlap{overlapCount === 1 ? "" : "s"}
            </span>
          )}
          <div className="flex-1 h-px bg-border" />
          {calendarConnected && !needsReconnect && (
            <button
              onClick={calendar.refresh}
              disabled={calendar.refreshing}
              className="font-body text-caption text-muted hover:text-text transition-colors disabled:text-dim min-h-[44px] px-1"
            >
              {calendar.refreshing ? "Refreshing…" : "Refresh"}
            </button>
          )}
        </div>

        {needsReconnect && (
          <Link
            href="/profile"
            className="flex items-center gap-3 mb-3 rounded-card bg-card border border-tobacco/40 px-4 py-3 min-h-[44px] hover:bg-card-hover transition-colors"
          >
            <AlertTriangle size={16} className="text-tobacco flex-shrink-0" aria-hidden />
            <span className="font-body text-sm text-text flex-1">Google Calendar disconnected</span>
            <span className="font-body text-caption text-tobacco">Reconnect</span>
          </Link>
        )}
        {calendar.data?.syncError && (
          <p className="t-meta mb-3">Couldn&apos;t reach one of your calendars. Showing the last sync.</p>
        )}

        {anytime.some((g) => g.items.length > 0) && (
          <Link
            href="/routines"
            className="flex items-center gap-3 mb-4 rounded-card bg-card px-4 py-3 min-h-[44px] hover:bg-card-hover transition-colors"
          >
            <ListChecks size={16} className="text-olive-light flex-shrink-0" aria-hidden />
            <span className="font-body text-sm text-text flex-1 min-w-0 truncate">
              Anytime: {anytime.filter((g) => g.items.length > 0).map((g) => g.name).join(", ")}
            </span>
            <ChevronRight size={16} className="text-muted flex-shrink-0" aria-hidden />
          </Link>
        )}

        {/* Hour grid */}
        <div className="relative" style={{ height: height + 8 }}>
          {hours.map((m) => (
            <div key={m} className="absolute left-0 right-0 flex items-center gap-2" style={{ top: (m - range.start) * PX_PER_MIN }}>
              <span className="font-body tabular-nums text-micro text-dim text-right -mt-2" style={{ width: GUTTER - 8 }}>
                {fmtHour(m)}
              </span>
              <div className="flex-1 h-px bg-card-hover" />
            </div>
          ))}

          {placed.map(({ block: b, col, cols }) => {
            const top = (b.start - range.start) * PX_PER_MIN + 1;
            const h = Math.max((b.end - b.start) * PX_PER_MIN - 2, 30);
            const style = {
              top,
              height: h,
              left: `calc(${GUTTER}px + (100% - ${GUTTER}px) * ${col / cols})`,
              width: `calc((100% - ${GUTTER}px) / ${cols} - 4px)`,
            };
            const tall = h >= 52;
            const roomy = cols === 1 || h >= 60;

            if (b.kind === "routine") {
              const s = routineState(b.group);
              const canStart = isToday && !s.complete && s.total > 0;
              return (
                <div
                  key={b.key}
                  className="absolute rounded-[10px] bg-olive-wash border border-olive/50 flex items-start overflow-hidden"
                  style={style}
                >
                  <button
                    onClick={() => setOpenKey(b.key)}
                    className="flex-1 min-w-0 h-full text-left px-2.5 py-1.5 flex flex-col"
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <ListChecks size={13} className="text-olive-light flex-shrink-0" aria-hidden />
                      <span className="font-body text-sm font-medium text-text truncate">{b.group.name}</span>
                    </span>
                    {tall && (
                      <span className={`font-body tabular-nums text-caption mt-0.5 truncate ${s.inProgress ? "text-amber" : "text-muted"}`}>
                        {s.inProgress ? "In progress" : s.complete ? "Done" : `${fmtClock(b.start)} · ${s.done}/${s.total} done`}
                      </span>
                    )}
                  </button>
                  {canStart && roomy && (
                    <button
                      onClick={() => startRoutine(b.group)}
                      aria-label={`${s.inProgress ? "Resume" : "Start"} ${b.group.name}`}
                      className={`mt-1.5 mr-1.5 min-w-[64px] h-11 rounded-lg font-body text-sm font-semibold text-bg flex-shrink-0 ${s.inProgress ? "bg-amber" : "bg-olive"}`}
                    >
                      {s.inProgress ? "Resume" : "Start"}
                    </button>
                  )}
                  {s.complete && roomy && (
                    <span className="mt-2 mr-2 px-2 py-0.5 rounded-pill bg-olive text-bg font-body text-micro font-medium flex-shrink-0">Done</span>
                  )}
                </div>
              );
            }

            const e = b.event;
            const clash = overlapsByKey.get(b.key);
            const cancelled = e.status === "cancelled";
            const chip = e.mark ? MARK_CHIP[e.mark] : null;
            return (
              <button
                key={b.key}
                onClick={() => setOpenKey(b.key)}
                className={`absolute rounded-[10px] bg-blue-wash border text-left flex items-start overflow-hidden ${
                  clash ? "border-tobacco" : "border-blue-light/50"
                }`}
                style={style}
              >
                <span className="flex-1 min-w-0 px-2.5 py-1.5 flex flex-col">
                  <span className="flex items-center gap-1.5 min-w-0">
                    <CalendarDays size={13} className="text-blue-light flex-shrink-0" aria-hidden />
                    <span className={`font-body text-sm font-medium truncate ${cancelled ? "text-dim line-through" : "text-text"}`}>
                      {e.title}
                    </span>
                  </span>
                  {tall && (
                    <span className="flex items-center gap-1 font-body tabular-nums text-caption text-muted mt-0.5 min-w-0">
                      {clash ? (
                        <>
                          <AlertTriangle size={13} className="text-tobacco flex-shrink-0" aria-hidden />
                          <span className="text-text truncate">Overlaps {clash[0]}</span>
                        </>
                      ) : (
                        <span className="truncate">{cancelled ? "Cancelled in Google" : fmtClock(b.start)}</span>
                      )}
                    </span>
                  )}
                </span>
                {roomy && !cancelled && (chip || e.markable) && (
                  <span
                    className={`mt-2 mr-2 px-2 py-0.5 rounded-pill border font-body text-micro font-medium flex-shrink-0 ${
                      chip ? chip.cls : "border-border-light text-text"
                    }`}
                  >
                    {chip ? chip.label : "Mark"}
                  </span>
                )}
              </button>
            );
          })}

          {showNow && (
            <div
              ref={nowRef}
              className="absolute right-0 flex items-center pointer-events-none"
              style={{ top: (nowMin - range.start) * PX_PER_MIN, left: GUTTER - 4 }}
              aria-hidden
            >
              <div className="w-2 h-2 rounded-full bg-burgundy-light" />
              <div className="flex-1 h-px bg-burgundy-light" />
            </div>
          )}
        </div>

        {blocks.length === 0 && (
          <p className="font-body text-sm text-muted text-center mt-4">
            Nothing scheduled. Give a routine a start time to place it here.
          </p>
        )}
      </div>

      {open && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-bg/70" role="dialog" aria-modal="true">
          <button className="flex-1" aria-label="Close" onClick={() => setOpenKey(null)} />
          <div className="mx-auto w-full max-w-mobile bg-card rounded-t-modal border-t border-border-light px-5 pt-3 pb-8" style={{ paddingBottom: "calc(2rem + env(safe-area-inset-bottom))" }}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className={open.kind === "routine" ? "text-olive-light" : "text-blue-light"}>
                  <p className="t-label text-inherit">{open.kind === "routine" ? "Routine" : "Calendar event"}</p>
                </div>
                <h2 className="font-heading text-2xl text-text mt-1">
                  {open.kind === "routine" ? open.group.name : open.event.title}
                </h2>
                <p className="font-body tabular-nums text-sm text-muted mt-1">
                  {fmtClock(open.start)} – {fmtClock(open.end)}
                  {open.kind === "event" && open.event.isRepeatable && (
                    <span className="inline-flex items-center gap-1 ml-2"><Repeat size={13} aria-hidden /> Repeats</span>
                  )}
                </p>
                {overlapsByKey.get(open.key) && (
                  <p className="flex items-center gap-1.5 font-body text-caption text-text mt-1.5">
                    <AlertTriangle size={13} className="text-tobacco" aria-hidden />
                    Overlaps your {overlapsByKey.get(open.key)!.join(", ")}
                  </p>
                )}
              </div>
              <button onClick={() => setOpenKey(null)} aria-label="Close" className="w-11 h-11 -mr-2 flex items-center justify-center text-muted hover:text-text">
                <X size={20} />
              </button>
            </div>

            {open.kind === "routine" && (() => {
              const s = routineState(open.group);
              const timed = new Set(timedItemsOnWeekday(open.group.items, weekdayOf(selectedDate)).map((i) => i._id));
              const canStart = isToday && !s.complete && s.total > 0;
              return (
                <>
                  <ul className="mt-4">
                    {s.visible.map((item) => {
                      const state = logByItem.get(item._id);
                      const done = state === "done";
                      const resolved = RESOLVED.has(state ?? "");
                      return (
                        <li key={item._id} className="flex items-center gap-3 min-h-[40px] border-b border-border">
                          <span className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${done ? "bg-olive border-olive" : "border-border-light"}`}>
                            {done && <Check size={12} className="text-bg" strokeWidth={3} />}
                          </span>
                          <span className={`flex-1 font-body text-sm ${resolved ? "text-dim" : "text-text"}`}>{item.name}</span>
                          {timed.has(item._id) && (
                            <span className="font-mono text-caption text-dim">{item.projectedMinutes}m</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  {canStart ? (
                    <button
                      onClick={() => startRoutine(open.group)}
                      className={`mt-5 w-full min-h-[52px] rounded-lg font-body text-base font-semibold text-bg ${s.inProgress ? "bg-amber" : "bg-olive"}`}
                    >
                      {s.inProgress ? "Resume routine" : s.done > 0 ? `Start routine · item ${Math.min(s.done + 1, s.total)} of ${s.total}` : "Start routine"}
                    </button>
                  ) : (
                    <p className="t-meta mt-4">
                      {s.complete ? "All done for this day." : "Routines can be started for today only."}
                    </p>
                  )}
                  <Link href="/routines" className="block text-center font-body text-caption text-muted hover:text-text mt-3 min-h-[44px] leading-[44px]">
                    Open in Routines
                  </Link>
                </>
              );
            })()}

            {open.kind === "event" && (() => {
              const e = open.event;
              if (e.status === "cancelled") {
                return <p className="t-meta mt-4">Cancelled in Google. It doesn&apos;t count for or against you.</p>;
              }
              const isFuture = new Date(e.start).getTime() > Date.now();
              return (
                <>
                  <p className="font-body text-sm text-text mt-5 mb-2.5">Did you keep it?</p>
                  <div className="grid grid-cols-3 gap-2" role="group" aria-label={`Did you keep ${e.title}?`}>
                    {MARK_OPTIONS.map((opt) => {
                      const active = e.mark === opt.value;
                      return (
                        <button
                          key={opt.value}
                          onClick={() => calendar.setMark(e, opt.value)}
                          disabled={!e.markable || calendar.pendingKey === eventKey(e)}
                          aria-pressed={active}
                          className={`min-h-[48px] rounded-lg border font-body text-sm font-medium transition-colors ${
                            active ? opt.active : e.markable ? "border-border text-muted hover:bg-card-hover hover:text-text" : "border-border text-dim"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="t-meta mt-2.5">
                    {e.markable
                      ? "Yes means you were there on time. Tap again to clear."
                      : isFuture
                        ? "You can mark it once it starts."
                        : "Marking window closed (7 days)."}
                  </p>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
