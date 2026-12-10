"use client";

import { useState, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Plus,
  Check,
  Trash2,
  ChevronDown,
  ChevronUp,
  Pencil,
  X,
  Eye,
  EyeOff,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import EditGoalSheet from "@/components/EditGoalSheet";
import EditGoalTaskSheet from "@/components/EditGoalTaskSheet";

// ── Types ─────────────────────────────────────────────────────────────────────

interface ITask {
  _id: string;
  name: string;
  done: boolean;
  completedAt: string | null;
  scheduledDate: string | null;
  estimatedMinutes: number | null;
  note: string | null;
}

interface IMilestone {
  _id: string;
  name: string;
  targetDate: string | null;
  order: number;
  complete: boolean;
  tasks: ITask[];
}

interface IGoal {
  _id: string;
  name: string;
  description: string | null;
  status: "active" | "complete" | "paused" | "abandoned";
  targetDate: string | null;
  progressPct: number;
  computedProgress: number;
  outcomeMetric: { label: string; targetValue: number; unit: string } | null;
  outcomeLog: Array<{ _id: string; value: number; date: string; note: string | null }>;
  milestones: IMilestone[];
}

interface Props {
  initialGoal: IGoal;
  today: string;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const STATUS_OPTIONS = [
  { value: "active",    label: "Active",    color: "text-blue-light",    bg: "bg-blue-muted/10 border-blue-muted/30"    },
  { value: "paused",    label: "Paused",    color: "text-amber",         bg: "bg-amber/10 border-amber/30"              },
  { value: "complete",  label: "Complete",  color: "text-olive",         bg: "bg-olive/10 border-olive/30"              },
  { value: "abandoned", label: "Abandoned", color: "text-dim",           bg: "bg-card border-border"                    },
] as const;

function progressBarColor(status: string) {
  if (status === "complete")  return "#5a6b35";
  if (status === "paused")    return "#c47a2a";
  if (status === "abandoned") return "#9d9581";
  return "#6390b0";
}

function fmtDate(dateStr: string | null): string {
  if (!dateStr) return "";
  return new Date(dateStr + "T12:00:00").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

// ── Add Task Inline Form ───────────────────────────────────────────────────────

function AddTaskForm({
  goalId,
  milestoneId,
  today,
  onAdded,
  onCancel,
}: {
  goalId: string;
  milestoneId: string;
  today: string;
  onAdded: (goal: IGoal) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [scheduleDate, setScheduleDate] = useState("");
  const [showDate, setShowDate] = useState(false);
  const [saving, setSaving] = useState(false);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => { ref.current?.focus(); }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    const res = await fetch(`/api/goals/${goalId}/milestones/${milestoneId}/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), scheduledDate: scheduleDate || undefined }),
    });
    if (res.ok) {
      const goal = await res.json();
      onAdded(goal);
    }
    setSaving(false);
  }

  return (
    <form onSubmit={submit} className="mt-2 pl-6">
      <input
        ref={ref}
        type="text"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Task name…"
        className="w-full bg-bg border border-border-light rounded-card px-3 py-2.5 font-body text-sm text-text placeholder:text-dim focus:outline-none focus:border-blue-light"
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
      />
      {showDate && (
        <input
          type="date"
          value={scheduleDate}
          onChange={(e) => setScheduleDate(e.target.value)}
          min={today}
          className="mt-2 w-full bg-bg border border-border rounded-card px-3 py-2 font-mono text-sm text-text focus:outline-none focus:border-blue-light"
        />
      )}
      <div className="flex items-center gap-2 mt-2">
        <button
          type="submit"
          disabled={!name.trim() || saving}
          className="bg-blue-muted text-text font-body text-xs font-medium px-3 py-1.5 rounded-pill disabled:opacity-50 min-h-[32px]"
        >
          {saving ? "Adding…" : "Add"}
        </button>
        <button
          type="button"
          onClick={() => setShowDate((v) => !v)}
          className="font-body text-caption text-muted px-2 py-1.5 rounded-pill border border-border min-h-[32px]"
        >
          {showDate ? "No date" : "+ Schedule"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="font-body text-caption text-muted ml-auto"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

// ── Task Row ───────────────────────────────────────────────────────────────────
// Checkbox toggles done; tapping the rest of the row opens EditGoalTaskSheet
// (rename / re-date / estimate / note / move / delete). No hover-only controls —
// they're invisible on iPhone.

function TaskRow({
  task,
  goalId,
  milestoneId,
  milestones,
  onUpdated,
}: {
  task: ITask;
  goalId: string;
  milestoneId: string;
  milestones: Array<{ _id: string; name: string }>;
  onUpdated: (goal: IGoal) => void;
}) {
  const [toggling, setToggling] = useState(false);
  const [editing, setEditing] = useState(false);

  async function toggleDone() {
    if (toggling) return;
    setToggling(true);
    const res = await fetch(
      `/api/goals/${goalId}/milestones/${milestoneId}/tasks/${task._id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ done: !task.done }),
      }
    );
    if (res.ok) onUpdated(await res.json());
    setToggling(false);
  }

  const meta: string[] = [];
  if (task.scheduledDate) meta.push(fmtDate(task.scheduledDate));
  if (task.estimatedMinutes) meta.push(`${task.estimatedMinutes}m`);

  return (
    <div className="flex items-start gap-1">
      {/* Checkbox — 44px hit area around a 20px box */}
      <button
        onClick={toggleDone}
        disabled={toggling}
        aria-label={task.done ? "Mark not done" : "Mark done"}
        className="-ml-3 w-11 min-h-[44px] flex-shrink-0 flex items-center justify-center"
      >
        <span
          className={`w-5 h-5 rounded border flex items-center justify-center transition-colors ${
            task.done ? "bg-olive border-olive" : "border-border-light bg-transparent"
          }`}
        >
          {task.done && <Check size={13} className="text-bg" strokeWidth={3} />}
        </span>
      </button>

      {/* Name + meta — tap to edit */}
      <button
        onClick={() => setEditing(true)}
        className="flex-1 min-w-0 text-left py-2.5 min-h-[44px]"
      >
        <span
          className={`font-body text-sm leading-tight ${
            task.done ? "line-through text-dim" : "text-text"
          }`}
        >
          {task.name}
        </span>
        {meta.length > 0 && (
          <div className="mt-0.5 font-mono text-micro text-blue-light">{meta.join(" · ")}</div>
        )}
        {task.note && (
          <div className="mt-0.5 font-body text-caption text-dim line-clamp-2">{task.note}</div>
        )}
      </button>

      {editing && (
        <EditGoalTaskSheet<IGoal>
          goalId={goalId}
          milestoneId={milestoneId}
          task={task}
          milestones={milestones}
          onSaved={onUpdated}
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  );
}

// ── Milestone Card ─────────────────────────────────────────────────────────────

function MilestoneCard({
  milestone,
  goalId,
  today,
  milestones,
  isFirst,
  isLast,
  onUpdated,
}: {
  milestone: IMilestone;
  goalId: string;
  today: string;
  milestones: Array<{ _id: string; name: string }>;
  isFirst: boolean;
  isLast: boolean;
  onUpdated: (goal: IGoal) => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const [addingTask, setAddingTask] = useState(false);
  const [editing, setEditing] = useState(false);
  const [nameVal, setNameVal] = useState(milestone.name);
  const [dateVal, setDateVal] = useState(milestone.targetDate ?? "");
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const doneTasks = milestone.tasks.filter((t) => t.done).length;
  const totalTasks = milestone.tasks.length;
  const hasNoTasks = totalTasks === 0;
  const overdue = !milestone.complete && !!milestone.targetDate && milestone.targetDate < today;

  const url = `/api/goals/${goalId}/milestones/${milestone._id}`;

  async function patch(body: Record<string, unknown>) {
    setBusy(true);
    const res = await fetch(url, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) onUpdated(await res.json());
    setBusy(false);
    return res.ok;
  }

  function startEdit() {
    setNameVal(milestone.name);
    setDateVal(milestone.targetDate ?? "");
    setEditing(true);
  }

  async function saveEdit(e?: React.FormEvent) {
    e?.preventDefault();
    if (!nameVal.trim() || busy) return;
    const ok = await patch({ name: nameVal.trim(), targetDate: dateVal || null });
    if (ok) setEditing(false);
  }

  async function toggleMilestoneComplete() {
    if (!hasNoTasks) return; // derived — can't manually toggle when tasks exist
    await patch({ complete: !milestone.complete });
  }

  async function deleteMilestone() {
    if (deleting) return;
    if (!confirm(`Delete milestone "${milestone.name}" and all its tasks?`)) return;
    setDeleting(true);
    const res = await fetch(url, { method: "DELETE" });
    if (res.ok) onUpdated(await res.json());
    else setDeleting(false);
  }

  return (
    <div
      className={`bg-card rounded-card border transition-opacity ${
        deleting ? "opacity-40 pointer-events-none" : ""
      } ${milestone.complete ? "border-olive/30" : "border-border"}`}
    >
      {editing ? (
        /* ── Edit mode: name, target date, reorder, delete ── */
        <form onSubmit={saveEdit} className="px-4 py-3 space-y-2">
          <input
            autoFocus
            type="text"
            value={nameVal}
            onChange={(e) => setNameVal(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
            className="w-full bg-bg border border-blue-light rounded px-3 py-2 font-body text-sm text-text focus:outline-none"
          />
          <div className="flex items-center gap-2">
            <label className="font-body text-caption text-dim flex-shrink-0">Target</label>
            <input
              type="date"
              value={dateVal}
              onChange={(e) => setDateVal(e.target.value)}
              className="flex-1 bg-bg border border-border rounded px-3 py-2 font-mono text-sm text-text focus:outline-none focus:border-blue-light"
              style={{ colorScheme: "dark" }}
            />
            {dateVal && (
              <button
                type="button"
                onClick={() => setDateVal("")}
                className="font-body text-caption text-muted px-2 min-h-[44px]"
              >
                Clear
              </button>
            )}
          </div>
          <div className="flex items-center gap-1 pt-1">
            <button
              type="button"
              onClick={() => patch({ move: "up" })}
              disabled={isFirst || busy}
              aria-label="Move milestone up"
              className="w-11 h-11 flex items-center justify-center text-muted border border-border rounded-card disabled:opacity-30"
            >
              <ArrowUp size={16} />
            </button>
            <button
              type="button"
              onClick={() => patch({ move: "down" })}
              disabled={isLast || busy}
              aria-label="Move milestone down"
              className="w-11 h-11 flex items-center justify-center text-muted border border-border rounded-card disabled:opacity-30"
            >
              <ArrowDown size={16} />
            </button>
            <button
              type="button"
              onClick={deleteMilestone}
              aria-label="Delete milestone"
              className="w-11 h-11 flex items-center justify-center text-burgundy-light border border-burgundy/30 rounded-card"
            >
              <Trash2 size={15} />
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="ml-auto font-body text-caption text-muted px-3 min-h-[44px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!nameVal.trim() || busy}
              className="bg-blue-muted text-text font-body text-sm font-medium px-4 rounded-card min-h-[44px] disabled:opacity-50"
            >
              Save
            </button>
          </div>
        </form>
      ) : (
        /* ── Milestone header ── */
        <div className="flex items-center gap-1 pl-1 pr-2 py-1">
          {/* Complete toggle (only active when no tasks) */}
          <button
            onClick={hasNoTasks ? toggleMilestoneComplete : undefined}
            className="w-11 h-11 flex-shrink-0 flex items-center justify-center"
            title={hasNoTasks ? "Mark complete" : "Completion is derived from tasks"}
            aria-label={hasNoTasks ? "Toggle milestone complete" : "Completion is derived from tasks"}
          >
            <span
              className={`w-5 h-5 rounded-sm border flex items-center justify-center transition-colors ${
                milestone.complete
                  ? "bg-olive border-olive"
                  : hasNoTasks
                  ? "border-border-light"
                  : "border-border opacity-40"
              }`}
            >
              {milestone.complete && <Check size={13} className="text-bg" strokeWidth={3} />}
            </span>
          </button>

          <div className="flex-1 min-w-0">
            <span
              className={`block font-body text-sm font-medium leading-tight ${
                milestone.complete ? "line-through text-dim" : "text-text"
              }`}
            >
              {milestone.name}
            </span>
            {(totalTasks > 0 || milestone.targetDate) && (
              <span className="block mt-0.5 font-mono text-micro">
                {totalTasks > 0 && <span className="text-dim">{doneTasks}/{totalTasks}</span>}
                {totalTasks > 0 && milestone.targetDate && <span className="text-dim"> · </span>}
                {milestone.targetDate && (
                  <span className={overdue ? "text-tobacco" : "text-dim"}>
                    {overdue ? "Overdue · " : ""}
                    {fmtDate(milestone.targetDate)}
                  </span>
                )}
              </span>
            )}
          </div>

          <button
            onClick={startEdit}
            aria-label="Edit milestone"
            className="text-dim hover:text-muted flex-shrink-0 w-11 h-11 flex items-center justify-center"
          >
            <Pencil size={14} />
          </button>
          <button
            onClick={() => setExpanded((v) => !v)}
            aria-label={expanded ? "Collapse" : "Expand"}
            className="text-dim flex-shrink-0 w-11 h-11 flex items-center justify-center"
          >
            {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
        </div>
      )}

      {/* Tasks */}
      {expanded && (
        <div className="px-4 pb-3 border-t border-border">
          {milestone.tasks.length > 0 && (
            <div className="divide-y divide-border">
              {milestone.tasks.map((task) => (
                <TaskRow
                  key={task._id}
                  task={task}
                  goalId={goalId}
                  milestoneId={milestone._id}
                  milestones={milestones}
                  onUpdated={onUpdated}
                />
              ))}
            </div>
          )}

          {addingTask ? (
            <AddTaskForm
              goalId={goalId}
              milestoneId={milestone._id}
              today={today}
              onAdded={(g) => { onUpdated(g); setAddingTask(false); }}
              onCancel={() => setAddingTask(false)}
            />
          ) : (
            <button
              onClick={() => setAddingTask(true)}
              className="mt-2 flex items-center gap-1.5 font-body text-caption text-muted hover:text-muted transition-colors min-h-[44px]"
            >
              <Plus size={13} />
              Add task
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ── Outcome Card ───────────────────────────────────────────────────────────────
// Periodic check-ins against the goal's outcome metric (weight, pages, revenue…).
// Separate from progress % — this is the real-world result, not the work done.

function OutcomeCard({
  goal,
  today,
  onUpdated,
}: {
  goal: IGoal;
  today: string;
  onUpdated: (goal: IGoal) => void;
}) {
  const metric = goal.outcomeMetric!;
  const [logging, setLogging] = useState(false);
  const [value, setValue] = useState("");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const log = goal.outcomeLog;
  const latest = log.length > 0 ? log[log.length - 1] : null;
  const recent = log.slice(-5).reverse();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const v = parseFloat(value);
    if (!Number.isFinite(v) || !date || busy) return;
    setBusy(true);
    const res = await fetch(`/api/goals/${goal._id}/outcome`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: v, date, note: note.trim() || null }),
    });
    if (res.ok) {
      onUpdated(await res.json());
      setValue("");
      setNote("");
      setDate(today);
      setLogging(false);
    }
    setBusy(false);
  }

  async function remove(entryId: string) {
    if (!confirm("Delete this check-in?")) return;
    const res = await fetch(`/api/goals/${goal._id}/outcome?entryId=${entryId}`, { method: "DELETE" });
    if (res.ok) onUpdated(await res.json());
  }

  return (
    <div className="bg-card rounded-card px-4 py-3.5 mb-6">
      <div className="flex items-center justify-between mb-2">
        <p className="t-label">{metric.label}</p>
        {!logging && (
          <button
            onClick={() => setLogging(true)}
            className="flex items-center gap-1 font-body text-caption text-blue-light min-h-[44px] -my-3 px-2 -mr-2"
          >
            <Plus size={13} /> Log
          </button>
        )}
      </div>
      <div className="flex items-baseline gap-2">
        <span className="font-mono text-2xl text-text">{latest ? latest.value : "—"}</span>
        <span className="font-mono text-sm text-muted">{metric.unit}</span>
        <span className="font-mono text-caption text-dim ml-auto">
          Target: {metric.targetValue} {metric.unit}
        </span>
      </div>

      {logging && (
        <form onSubmit={submit} className="mt-3 space-y-2">
          <div className="flex gap-2">
            <input
              autoFocus
              type="number"
              inputMode="decimal"
              step="any"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={`Value (${metric.unit})`}
              className="flex-1 min-w-0 bg-bg border border-border-light rounded-card px-3 py-2.5 font-mono text-sm text-text placeholder:text-dim focus:outline-none focus:border-blue-light"
            />
            <input
              type="date"
              value={date}
              max={today}
              onChange={(e) => setDate(e.target.value)}
              className="bg-bg border border-border rounded-card px-3 py-2.5 font-mono text-sm text-text focus:outline-none focus:border-blue-light"
              style={{ colorScheme: "dark" }}
            />
          </div>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note (optional)"
            className="w-full bg-bg border border-border rounded-card px-3 py-2.5 font-body text-sm text-text placeholder:text-dim focus:outline-none focus:border-blue-light"
          />
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={!value || !date || busy}
              className="bg-blue-muted text-text font-body text-sm font-medium px-4 rounded-card min-h-[44px] disabled:opacity-50"
            >
              {busy ? "Saving…" : "Save check-in"}
            </button>
            <button
              type="button"
              onClick={() => setLogging(false)}
              className="font-body text-caption text-muted px-3 min-h-[44px]"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {recent.length > 0 && (
        <div className="mt-3 pt-2 border-t border-border divide-y divide-border">
          {recent.map((e) => (
            <div key={e._id} className="flex items-center gap-3">
              <span className="font-mono text-caption text-dim w-24 flex-shrink-0">{fmtDate(e.date)}</span>
              <span className="font-mono text-sm text-text">{e.value}</span>
              <span className="flex-1 min-w-0 truncate font-body text-caption text-dim">{e.note}</span>
              <button
                onClick={() => remove(e._id)}
                aria-label="Delete check-in"
                className="text-dim hover:text-burgundy-light w-11 h-11 -mr-3 flex items-center justify-center flex-shrink-0"
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Main Detail View ───────────────────────────────────────────────────────────

export default function GoalDetailView({ initialGoal, today }: Props) {
  const router = useRouter();
  const [goal, setGoal] = useState<IGoal>(initialGoal);
  const [addingMilestone, setAddingMilestone] = useState(false);
  const [newMilestoneName, setNewMilestoneName] = useState("");
  const [savingMilestone, setSavingMilestone] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameVal, setNameVal] = useState(goal.name);
  const [showStatusMenu, setShowStatusMenu] = useState(false);
  // Session-only — resets on reload, no persistence needed per the brief.
  const [hideCompleted, setHideCompleted] = useState(false);
  const [editingGoal, setEditingGoal] = useState(false);
  const msRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (addingMilestone) setTimeout(() => msRef.current?.focus(), 50);
  }, [addingMilestone]);

  async function addMilestone(e: React.FormEvent) {
    e.preventDefault();
    if (!newMilestoneName.trim() || savingMilestone) return;
    setSavingMilestone(true);
    const res = await fetch(`/api/goals/${goal._id}/milestones`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newMilestoneName.trim() }),
    });
    if (res.ok) {
      setGoal(await res.json());
      setNewMilestoneName("");
      setAddingMilestone(false);
    }
    setSavingMilestone(false);
  }

  async function updateStatus(status: string) {
    setShowStatusMenu(false);
    const res = await fetch(`/api/goals/${goal._id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (res.ok) setGoal(await res.json());
  }

  async function saveName() {
    if (!nameVal.trim() || nameVal === goal.name) {
      setEditingName(false);
      setNameVal(goal.name);
      return;
    }
    const res = await fetch(`/api/goals/${goal._id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: nameVal.trim() }),
    });
    if (res.ok) setGoal(await res.json());
    setEditingName(false);
  }

  const pct = goal.computedProgress;
  const statusOpt = STATUS_OPTIONS.find((s) => s.value === goal.status) ?? STATUS_OPTIONS[0];

  const totalTasks = goal.milestones.flatMap((m) => m.tasks).length;
  const doneTasks  = goal.milestones.flatMap((m) => m.tasks).filter((t) => t.done).length;
  const totalMs    = goal.milestones.length;
  const doneMs     = goal.milestones.filter((m) => m.complete).length;

  let progressLabel = `${pct}% complete`;
  if (totalTasks > 0)    progressLabel += ` — ${doneTasks} of ${totalTasks} tasks done`;
  else if (totalMs > 0)  progressLabel += ` — ${doneMs} of ${totalMs} milestones`;

  const milestoneOptions = goal.milestones.map((m) => ({ _id: m._id, name: m.name }));

  const visibleMilestones = hideCompleted
    ? goal.milestones.filter((m) => !m.complete)
    : goal.milestones;

  return (
    <div className="min-h-dvh bg-bg">
      {/* ── Back + title + completed-milestones toggle ──
          fixed top-0, matching Header's own positioning exactly (env(safe-area-inset-top),
          full-bleed bg-bg + border-b with centered inner content) — this page has no
          shared Header, so this bar fills the same top strip .app-scroll's
          padding-top reserves for it, rather than sitting in-flow below that gap. */}
      <div
        className="fixed top-0 left-0 right-0 z-30 bg-bg border-b border-border"
        style={{ paddingTop: "env(safe-area-inset-top)" }}
      >
        <div className="mx-auto max-w-mobile px-4 h-16 flex items-center gap-3">
          <button
            onClick={() => router.back()}
            className="text-dim hover:text-muted flex-shrink-0 min-w-[44px] min-h-[44px] flex items-center justify-center -ml-2"
          >
            <ArrowLeft size={20} />
          </button>

          {editingName ? (
            <input
              autoFocus
              type="text"
              value={nameVal}
              onChange={(e) => setNameVal(e.target.value)}
              onBlur={saveName}
              onKeyDown={(e) => {
                if (e.key === "Enter") saveName();
                if (e.key === "Escape") { setEditingName(false); setNameVal(goal.name); }
              }}
              className="flex-1 bg-bg border border-blue-light rounded-card px-3 py-2 font-heading text-xl text-text focus:outline-none"
            />
          ) : (
            <h1
              className="flex-1 font-heading text-xl text-text leading-tight cursor-pointer truncate"
              onClick={() => setEditingName(true)}
            >
              {goal.name}
            </h1>
          )}

          <button
            onClick={() => setHideCompleted((v) => !v)}
            className={`flex-shrink-0 min-w-[44px] min-h-[44px] flex items-center justify-center transition-colors ${
              hideCompleted ? "text-olive" : "text-dim hover:text-muted"
            }`}
            title={hideCompleted ? "Show completed milestones" : "Hide completed milestones"}
            aria-pressed={hideCompleted}
          >
            {hideCompleted ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>

          <button
            onClick={() => setEditingGoal(true)}
            className="flex-shrink-0 min-w-[44px] min-h-[44px] flex items-center justify-center text-dim hover:text-muted -mr-2"
            title="Edit goal"
            aria-label="Edit goal"
          >
            <Pencil size={17} />
          </button>
        </div>
      </div>

      <div className="mx-auto max-w-mobile px-4 pt-5 pb-24">
        {/* ── Status + target date ── */}
        <div className="flex items-center gap-3 mb-6">
          <div className="relative">
            <button
              onClick={() => setShowStatusMenu((v) => !v)}
              className={`font-body text-xs px-3 py-1.5 rounded-pill border ${statusOpt.bg} ${statusOpt.color} flex items-center gap-1.5`}
            >
              {statusOpt.label}
              <ChevronDown size={13} />
            </button>
            {showStatusMenu && (
              <div className="absolute top-full mt-1 left-0 bg-card border border-border rounded-card overflow-hidden z-20 shadow-lg min-w-[140px]">
                {STATUS_OPTIONS.map((s) => (
                  <button
                    key={s.value}
                    onClick={() => updateStatus(s.value)}
                    className={`w-full text-left px-4 py-2.5 font-body text-xs hover:bg-card-hover ${s.color}`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            onClick={() => setEditingGoal(true)}
            className="font-body text-caption text-muted hover:text-muted min-h-[44px]"
          >
            {goal.targetDate ? (
              <span className={goal.status === "active" && goal.targetDate < today ? "text-tobacco" : ""}>
                {goal.status === "active" && goal.targetDate < today ? "Overdue · " : "Due "}
                {fmtDate(goal.targetDate)}
              </span>
            ) : (
              "+ Target date"
            )}
          </button>

          {showStatusMenu && (
            <button
              className="fixed inset-0 z-10"
              onClick={() => setShowStatusMenu(false)}
            />
          )}
        </div>

        {/* ── Progress ── */}
        <div className="bg-card rounded-card px-4 py-4 mb-6">
          <div className="flex items-end justify-between mb-2">
            <span
              className="font-mono text-3xl font-semibold"
              style={{ color: progressBarColor(goal.status) }}
            >
              {pct}%
            </span>
            {totalTasks === 0 && totalMs === 0 && (
              <div className="flex items-center gap-2">
                <span className="font-body text-caption text-dim">Manual</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={goal.progressPct}
                  onChange={async (e) => {
                    const v = parseInt(e.target.value);
                    setGoal((prev) => ({ ...prev, progressPct: v, computedProgress: v }));
                    await fetch(`/api/goals/${goal._id}`, {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ progressPct: v }),
                    });
                  }}
                  className="w-24 accent-blue-muted"
                />
              </div>
            )}
          </div>
          <div className="h-2 bg-border rounded-full overflow-hidden mb-2">
            <div
              className="h-full rounded-full transition-all duration-700"
              style={{ width: `${pct}%`, backgroundColor: progressBarColor(goal.status) }}
            />
          </div>
          <p className="font-body text-caption text-dim">{progressLabel}</p>
        </div>

        {/* ── Description ── */}
        {goal.description ? (
          <button onClick={() => setEditingGoal(true)} className="block w-full text-left mb-6 px-1">
            <p className="font-body text-sm text-muted leading-relaxed whitespace-pre-line">{goal.description}</p>
          </button>
        ) : (
          <button
            onClick={() => setEditingGoal(true)}
            className="mb-4 px-1 font-body text-caption text-muted hover:text-muted min-h-[44px]"
          >
            + Add description
          </button>
        )}

        {/* ── Outcome metric ── */}
        {goal.outcomeMetric && <OutcomeCard goal={goal} today={today} onUpdated={setGoal} />}

        {/* ── Milestones ── */}
        <div className="mb-6">
          <p className="t-label mb-3">
            Milestones
          </p>

          {goal.milestones.length === 0 && !addingMilestone && (
            <p className="font-body text-sm text-muted px-1 mb-3">
              Break this goal into milestones to track progress.
            </p>
          )}

          {goal.milestones.length > 0 && visibleMilestones.length === 0 && (
            <p className="font-body text-sm text-muted px-1 mb-3">
              All milestones complete —{" "}
              <button onClick={() => setHideCompleted(false)} className="underline text-muted hover:text-text">
                show them
              </button>
              .
            </p>
          )}

          <div className="space-y-2">
            {visibleMilestones.map((m) => {
              const idx = goal.milestones.findIndex((x) => x._id === m._id);
              return (
                <MilestoneCard
                  key={m._id}
                  milestone={m}
                  goalId={goal._id}
                  today={today}
                  milestones={milestoneOptions}
                  isFirst={idx === 0}
                  isLast={idx === goal.milestones.length - 1}
                  onUpdated={setGoal}
                />
              );
            })}
          </div>

          {/* Add milestone form */}
          {addingMilestone ? (
            <form onSubmit={addMilestone} className="mt-3">
              <input
                ref={msRef}
                type="text"
                value={newMilestoneName}
                onChange={(e) => setNewMilestoneName(e.target.value)}
                placeholder="Milestone name…"
                className="w-full bg-card border border-blue-light rounded-card px-4 py-3 font-body text-sm text-text placeholder:text-dim focus:outline-none"
                onKeyDown={(e) => e.key === "Escape" && setAddingMilestone(false)}
              />
              <div className="flex gap-2 mt-2">
                <button
                  type="submit"
                  disabled={!newMilestoneName.trim() || savingMilestone}
                  className="bg-blue-muted text-text font-body text-sm font-medium px-4 py-2.5 rounded-card disabled:opacity-50 min-h-[40px]"
                >
                  {savingMilestone ? "Adding…" : "Add"}
                </button>
                <button
                  type="button"
                  onClick={() => { setAddingMilestone(false); setNewMilestoneName(""); }}
                  className="flex items-center gap-1 text-muted font-body text-xs px-3 py-2.5 rounded-card border border-border min-h-[40px]"
                >
                  <X size={14} /> Cancel
                </button>
              </div>
            </form>
          ) : (
            <button
              onClick={() => setAddingMilestone(true)}
              className="mt-3 flex items-center gap-2 font-body text-sm text-muted hover:text-text transition-colors min-h-[40px]"
            >
              <Plus size={15} />
              Add milestone
            </button>
          )}
        </div>
      </div>

      {editingGoal && (
        <EditGoalSheet<IGoal>
          goal={goal}
          onSaved={(g) => { setGoal(g); setNameVal(g.name); }}
          onDeleted={() => { router.push("/goals"); router.refresh(); }}
          onClose={() => setEditingGoal(false)}
        />
      )}
    </div>
  );
}
