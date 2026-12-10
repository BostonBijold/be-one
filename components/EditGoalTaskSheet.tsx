"use client";

import { useState } from "react";
import { X, Trash2 } from "lucide-react";

interface TaskFields {
  _id: string;
  name: string;
  scheduledDate: string | null;
  estimatedMinutes: number | null;
  note: string | null;
}

interface Props<G> {
  goalId: string;
  milestoneId: string;
  task: TaskFields;
  milestones: Array<{ _id: string; name: string }>;
  onSaved: (goal: G) => void;
  onClose: () => void;
}

const labelCls = "t-label";
const inputCls =
  "w-full bg-bg border border-border rounded-card px-3 py-3 font-body text-sm text-text placeholder:text-dim outline-none focus:border-border-light";

// Edit a goal task (a "story" in the goal's backlog): rename, re-date, re-estimate,
// add a note, move it to another milestone, or delete it.
export default function EditGoalTaskSheet<G>({
  goalId,
  milestoneId,
  task,
  milestones,
  onSaved,
  onClose,
}: Props<G>) {
  const [name, setName] = useState(task.name);
  const [scheduledDate, setScheduledDate] = useState(task.scheduledDate ?? "");
  const [estimatedMins, setEstimatedMins] = useState(
    task.estimatedMinutes != null ? String(task.estimatedMinutes) : ""
  );
  const [note, setNote] = useState(task.note ?? "");
  const [targetMilestone, setTargetMilestone] = useState(milestoneId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const url = `/api/goals/${goalId}/milestones/${milestoneId}/tasks/${task._id}`;

  async function save() {
    if (!name.trim() || busy) return;
    setBusy(true);
    setError("");
    const mins = parseInt(estimatedMins);
    const res = await fetch(url, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: name.trim(),
        scheduledDate: scheduledDate || null,
        estimatedMinutes: Number.isFinite(mins) && mins > 0 ? mins : null,
        note: note.trim() || null,
        milestoneId: targetMilestone,
      }),
    });
    if (res.ok) {
      onSaved(await res.json());
      onClose();
    } else {
      setError("Couldn't save changes. Try again.");
      setBusy(false);
    }
  }

  async function deleteTask() {
    if (busy) return;
    setBusy(true);
    const res = await fetch(url, { method: "DELETE" });
    if (res.ok) {
      onSaved(await res.json());
      onClose();
    } else {
      setError("Couldn't delete task. Try again.");
      setBusy(false);
    }
  }

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-5 pointer-events-none">
        <div
          className="w-full max-w-mobile bg-card rounded-2xl overflow-hidden flex flex-col pointer-events-auto"
          style={{ maxHeight: "85dvh" }}
        >
          <div className="flex items-center justify-between px-5 pt-5 pb-4 border-b border-border flex-shrink-0">
            <h2 className="font-heading text-lg text-text">Edit Task</h2>
            <button onClick={onClose} className="w-11 h-11 -mr-2 flex items-center justify-center text-dim" aria-label="Close">
              <X size={18} />
            </button>
          </div>

          <div className="overflow-y-auto flex-1 px-5 py-5 space-y-5">
            <div className="space-y-1.5">
              <label className={labelCls}>Task</label>
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
            </div>

            {milestones.length > 1 && (
              <div className="space-y-1.5">
                <label className={labelCls}>Milestone</label>
                <select
                  value={targetMilestone}
                  onChange={(e) => setTargetMilestone(e.target.value)}
                  className={inputCls}
                  style={{ colorScheme: "dark" }}
                >
                  {milestones.map((m) => (
                    <option key={m._id} value={m._id}>{m.name}</option>
                  ))}
                </select>
              </div>
            )}

            <div className="space-y-1.5">
              <label className={labelCls}>Scheduled date</label>
              <div className="flex gap-2">
                <input
                  type="date"
                  value={scheduledDate}
                  onChange={(e) => setScheduledDate(e.target.value)}
                  className={`${inputCls} font-mono`}
                  style={{ colorScheme: "dark" }}
                />
                {scheduledDate && (
                  <button
                    type="button"
                    onClick={() => setScheduledDate("")}
                    className="px-3 border border-border rounded-card font-body text-caption text-muted min-h-[44px]"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className={labelCls}>
                Estimated minutes <span className="normal-case font-body">(optional)</span>
              </label>
              <input
                type="number"
                min={1}
                inputMode="numeric"
                value={estimatedMins}
                onChange={(e) => setEstimatedMins(e.target.value)}
                placeholder="30"
                className={`${inputCls} font-mono`}
              />
            </div>

            <div className="space-y-1.5">
              <label className={labelCls}>Note</label>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={3}
                placeholder="Acceptance criteria, blockers, context…"
                className={`${inputCls} resize-none`}
              />
            </div>

            {error && <p className="font-body text-xs text-burgundy-light">{error}</p>}
          </div>

          <div className="px-5 pb-5 pt-1 flex-shrink-0 flex gap-2">
            <button
              onClick={deleteTask}
              disabled={busy}
              aria-label="Delete task"
              className="flex items-center justify-center px-4 border border-burgundy/30 text-burgundy-light rounded-card min-h-[48px] disabled:opacity-40"
            >
              <Trash2 size={16} />
            </button>
            <button
              onClick={save}
              disabled={!name.trim() || busy}
              className="flex-1 bg-blue-muted text-text font-body font-medium py-3.5 rounded-card min-h-[48px] disabled:opacity-40 transition-opacity"
            >
              {busy ? "Saving…" : "Save Changes"}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
