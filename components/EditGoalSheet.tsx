"use client";

import { useState } from "react";
import { X, Trash2 } from "lucide-react";

interface GoalFields {
  _id: string;
  name: string;
  description: string | null;
  targetDate: string | null;
  outcomeMetric: { label: string; targetValue: number; unit: string } | null;
}

interface Props<G> {
  goal: GoalFields;
  onSaved: (goal: G) => void;
  onDeleted: () => void;
  onClose: () => void;
}

const labelCls = "t-label";
const inputCls =
  "w-full bg-bg border border-border rounded-card px-3 py-3 font-body text-sm text-text placeholder:text-dim outline-none focus:border-border-light";

export default function EditGoalSheet<G>({ goal, onSaved, onDeleted, onClose }: Props<G>) {
  const [name, setName] = useState(goal.name);
  const [description, setDescription] = useState(goal.description ?? "");
  const [targetDate, setTargetDate] = useState(goal.targetDate ?? "");
  const [trackOutcome, setTrackOutcome] = useState(goal.outcomeMetric !== null);
  const [outcomeLabel, setOutcomeLabel] = useState(goal.outcomeMetric?.label ?? "");
  const [outcomeTarget, setOutcomeTarget] = useState(
    goal.outcomeMetric ? String(goal.outcomeMetric.targetValue) : ""
  );
  const [outcomeUnit, setOutcomeUnit] = useState(goal.outcomeMetric?.unit ?? "");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  const outcomeValid =
    !trackOutcome ||
    (outcomeLabel.trim() && outcomeUnit.trim() && Number.isFinite(parseFloat(outcomeTarget)));

  async function save() {
    if (!name.trim() || !outcomeValid || saving) return;
    setSaving(true);
    setError("");
    const res = await fetch(`/api/goals/${goal._id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: name.trim(),
        description: description.trim() || null,
        targetDate: targetDate || null,
        outcomeMetric: trackOutcome
          ? { label: outcomeLabel.trim(), unit: outcomeUnit.trim(), targetValue: parseFloat(outcomeTarget) }
          : null,
      }),
    });
    if (res.ok) {
      onSaved(await res.json());
      onClose();
    } else {
      setError("Couldn't save changes. Try again.");
      setSaving(false);
    }
  }

  async function deleteGoal() {
    if (deleting) return;
    if (!confirm(`Delete "${goal.name}" and all its milestones, tasks and check-ins? This can't be undone.`)) return;
    setDeleting(true);
    const res = await fetch(`/api/goals/${goal._id}`, { method: "DELETE" });
    if (res.ok) onDeleted();
    else {
      setError("Couldn't delete goal. Try again.");
      setDeleting(false);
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
            <h2 className="font-heading text-lg text-text">Edit Goal</h2>
            <button onClick={onClose} className="w-11 h-11 -mr-2 flex items-center justify-center text-dim" aria-label="Close">
              <X size={18} />
            </button>
          </div>

          <div className="overflow-y-auto flex-1 px-5 py-5 space-y-5">
            <div className="space-y-1.5">
              <label className={labelCls}>Goal</label>
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
            </div>

            <div className="space-y-1.5">
              <label className={labelCls}>Description</label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Why does this matter? What does done look like?"
                rows={3}
                className={`${inputCls} resize-none`}
              />
            </div>

            <div className="space-y-1.5">
              <label className={labelCls}>Target date</label>
              <div className="flex gap-2">
                <input
                  type="date"
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  className={`${inputCls} font-mono`}
                  style={{ colorScheme: "dark" }}
                />
                {targetDate && (
                  <button
                    type="button"
                    onClick={() => setTargetDate("")}
                    className="px-3 border border-border rounded-card font-body text-caption text-muted min-h-[44px]"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <label className="flex items-center gap-3 min-h-[44px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={trackOutcome}
                  onChange={(e) => setTrackOutcome(e.target.checked)}
                  className="w-5 h-5 accent-blue-muted"
                />
                <span className="font-body text-sm text-muted">Track a measurable outcome</span>
              </label>
              {trackOutcome && (
                <div className="space-y-2">
                  <input
                    type="text"
                    value={outcomeLabel}
                    onChange={(e) => setOutcomeLabel(e.target.value)}
                    placeholder="Label, e.g. Weight"
                    className={inputCls}
                  />
                  <div className="flex gap-2">
                    <input
                      type="number"
                      inputMode="decimal"
                      value={outcomeTarget}
                      onChange={(e) => setOutcomeTarget(e.target.value)}
                      placeholder="Target"
                      className={`${inputCls} font-mono`}
                    />
                    <input
                      type="text"
                      value={outcomeUnit}
                      onChange={(e) => setOutcomeUnit(e.target.value)}
                      placeholder="Unit, e.g. lbs"
                      className={inputCls}
                    />
                  </div>
                  {goal.outcomeMetric && (
                    <p className="font-body text-caption text-dim">
                      Existing check-ins are kept if you change the label or target.
                    </p>
                  )}
                </div>
              )}
            </div>

            {error && <p className="font-body text-xs text-burgundy-light">{error}</p>}
          </div>

          <div className="px-5 pb-5 pt-1 flex-shrink-0 flex gap-2">
            <button
              onClick={deleteGoal}
              disabled={deleting}
              aria-label="Delete goal"
              className="flex items-center justify-center px-4 border border-burgundy/30 text-burgundy-light rounded-card min-h-[48px] disabled:opacity-40"
            >
              <Trash2 size={16} />
            </button>
            <button
              onClick={save}
              disabled={!name.trim() || !outcomeValid || saving}
              className="flex-1 bg-blue-muted text-text font-body font-medium py-3.5 rounded-card min-h-[48px] disabled:opacity-40 transition-opacity"
            >
              {saving ? "Saving…" : "Save Changes"}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
