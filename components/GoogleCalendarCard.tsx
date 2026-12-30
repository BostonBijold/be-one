"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarDays, Check, AlertTriangle } from "lucide-react";
import { connectGoogleCalendarAction } from "@/lib/calendar-actions";

// Profile card for the shared Google Calendar connection.
// Renders nothing for accounts without Google sign-in.
// See docs/features/schedule-accuracy.md, "Profile UI".

interface Status {
  eligible: boolean;
  connected: boolean;
  needsReconnect: boolean;
  googleEmail: string | null;
  readCalendarIds: string[];
  workCalendarId: string | null;
  routineCalendarId: string | null;
}

interface Calendar {
  id: string;
  summary: string;
  primary: boolean;
  writable: boolean;
  backgroundColor: string | null;
}

function ConnectButton({ label }: { label: string }) {
  return (
    <form action={connectGoogleCalendarAction}>
      <button
        type="submit"
        className="w-full py-3 rounded-lg bg-olive text-bg font-body text-sm font-semibold hover:bg-olive-light transition-colors min-h-[44px]"
      >
        {label}
      </button>
    </form>
  );
}

// canUseWork: show the /work write-back picker (admin-only, same gate as /work).
export default function GoogleCalendarCard({ canUseWork = false }: { canUseWork?: boolean }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [calendars, setCalendars] = useState<Calendar[] | null>(null);
  const [calendarsError, setCalendarsError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  const applyError = useCallback((code: unknown) => {
    if (code === "reconnect_required") {
      setStatus((s) => (s ? { ...s, needsReconnect: true } : s));
    }
  }, []);

  useEffect(() => {
    fetch("/api/calendar/connection")
      .then((r) => (r.ok ? r.json() : null))
      .then((s: Status | null) => setStatus(s))
      .catch(() => setStatus(null));
  }, []);

  useEffect(() => {
    if (!status?.connected || status.needsReconnect || calendars) return;
    fetch("/api/calendar/calendars")
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok) {
          applyError(body.error);
          setCalendarsError(true);
          return;
        }
        setCalendars(body.calendars as Calendar[]);
      })
      .catch(() => setCalendarsError(true));
  }, [status, calendars, applyError]);

  const toggleCalendar = async (id: string) => {
    if (!status || saving) return;
    const next = status.readCalendarIds.includes(id)
      ? status.readCalendarIds.filter((c) => c !== id)
      : [...status.readCalendarIds, id];
    const prev = status;
    setStatus({ ...status, readCalendarIds: next });
    setSaving(true);
    try {
      const r = await fetch("/api/calendar/connection", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ readCalendarIds: next }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) {
        setStatus(prev);
        applyError(body.error);
      } else {
        setStatus(body as Status);
      }
    } catch {
      setStatus(prev);
    } finally {
      setSaving(false);
    }
  };

  const setWriteCalendar = async (field: "workCalendarId" | "routineCalendarId", id: string | null) => {
    if (!status || saving) return;
    const prev = status;
    setStatus({ ...status, [field]: id });
    setSaving(true);
    try {
      let timeZone = "UTC";
      try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { /* keep UTC */ }
      const r = await fetch("/api/calendar/connection", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: id, timeZone }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) {
        setStatus(prev);
        applyError(body.error);
      } else {
        setStatus(body as Status);
      }
    } catch {
      setStatus(prev);
    } finally {
      setSaving(false);
    }
  };

  const disconnect = async () => {
    setSaving(true);
    try {
      const r = await fetch("/api/calendar/connection", { method: "DELETE" });
      if (r.ok) {
        setStatus((await r.json()) as Status);
        setCalendars(null);
        setConfirmDisconnect(false);
      }
    } finally {
      setSaving(false);
    }
  };

  if (!status?.eligible) return null;

  return (
    <div className="bg-card rounded-card border border-border p-5">
      <div className="flex items-center gap-2 mb-2">
        <CalendarDays size={16} className="text-muted" />
        <p className="t-label">Google Calendar</p>
      </div>

      {!status.connected && !status.needsReconnect && (
        <>
          <p className="font-body text-xs text-muted mb-4">
            Connect your calendar to mark each scheduled event as kept, missed or cancelled, and track your schedule accuracy week to week.
          </p>
          <ConnectButton label="Connect Google Calendar" />
        </>
      )}

      {status.needsReconnect && (
        <>
          <div className="flex items-start gap-2 mb-4 px-3 py-2.5 rounded-card bg-tobacco/10 border border-tobacco/30">
            <AlertTriangle size={14} className="text-tobacco flex-shrink-0 mt-0.5" />
            <p className="font-body text-xs text-text">
              Google stopped accepting Be One&apos;s access. Reconnect to keep tracking events.
            </p>
          </div>
          <ConnectButton label="Reconnect" />
        </>
      )}

      {status.connected && !status.needsReconnect && (
        <>
          <p className="font-body text-xs text-muted mb-4">
            Connected as <span className="text-text">{status.googleEmail}</span>
          </p>

          <p className="font-body text-xs text-muted mb-2">Calendars to track</p>
          {calendars === null && !calendarsError && (
            <p className="t-meta mb-4">Loading calendars…</p>
          )}
          {calendarsError && (
            <p className="font-body text-xs text-burgundy-light mb-4">Couldn&apos;t load your calendars. Try again later.</p>
          )}
          {calendars && (
            <ul className="mb-4 -mx-1">
              {calendars.map((c) => {
                const on = status.readCalendarIds.includes(c.id);
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => toggleCalendar(c.id)}
                      disabled={saving}
                      aria-pressed={on}
                      className="w-full flex items-center gap-3 px-1 min-h-[44px] rounded-lg hover:bg-card-hover transition-colors text-left disabled:cursor-wait"
                    >
                      <span
                        className={`w-5 h-5 rounded flex items-center justify-center flex-shrink-0 border ${
                          on ? "bg-olive border-olive" : "border-border-light"
                        }`}
                      >
                        {on && <Check size={14} className="text-bg" strokeWidth={3} />}
                      </span>
                      <span
                        className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                        style={{ backgroundColor: c.backgroundColor ?? undefined }}
                        aria-hidden
                      />
                      <span className="font-body text-sm text-text truncate flex-1">{c.summary}</span>
                      {c.primary && <span className="t-meta flex-shrink-0">Primary</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {calendars && (
            <div className="mb-4">
              <label htmlFor="routine-calendar" className="block font-body text-xs text-muted mb-2">
                Show routines on
              </label>
              <select
                id="routine-calendar"
                value={status.routineCalendarId ?? ""}
                onChange={(e) => setWriteCalendar("routineCalendarId", e.target.value || null)}
                disabled={saving}
                className="w-full bg-bg border border-border rounded-lg px-3 min-h-[44px] font-body text-sm text-text outline-none focus:border-border-light"
              >
                <option value="">Off</option>
                {calendars.filter((c) => c.writable).map((c) => (
                  <option key={c.id} value={c.id}>{c.summary}</option>
                ))}
              </select>
              <p className="t-meta mt-1.5">
                Each timed routine becomes a weekly repeating block. Be One keeps it in sync, so change times and items in the app.
              </p>
            </div>
          )}

          {canUseWork && calendars && (
            <div className="mb-4">
              <label htmlFor="work-calendar" className="block font-body text-xs text-muted mb-2">
                Write /work sessions to
              </label>
              <select
                id="work-calendar"
                value={status.workCalendarId ?? ""}
                onChange={(e) => setWriteCalendar("workCalendarId", e.target.value || null)}
                disabled={saving}
                className="w-full bg-bg border border-border rounded-lg px-3 min-h-[44px] font-body text-sm text-text outline-none focus:border-border-light"
              >
                <option value="">Off</option>
                {calendars.filter((c) => c.writable).map((c) => (
                  <option key={c.id} value={c.id}>{c.summary}</option>
                ))}
              </select>
              <p className="t-meta mt-1.5">
                Only new sessions go to the chosen calendar. Breaks aren&apos;t written.
              </p>
            </div>
          )}

          {confirmDisconnect ? (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmDisconnect(false)}
                disabled={saving}
                className="flex-1 py-3 rounded-lg border border-border text-muted font-body text-sm hover:bg-card-hover transition-colors min-h-[44px]"
              >
                Keep
              </button>
              <button
                type="button"
                onClick={disconnect}
                disabled={saving}
                className="flex-1 py-3 rounded-lg bg-burgundy text-text font-body text-sm hover:opacity-90 transition-opacity min-h-[44px]"
              >
                {saving ? "Disconnecting…" : "Disconnect"}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDisconnect(true)}
              className="font-body text-xs text-muted hover:text-burgundy-light transition-colors min-h-[44px]"
            >
              Disconnect Google Calendar
            </button>
          )}
        </>
      )}
    </div>
  );
}
