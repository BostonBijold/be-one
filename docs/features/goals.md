> **Keep this file updated after any code change in this area — do not let it drift from actual implementation.**

# Goals

`/goals` (`GoalsView.tsx`) and `/goals/[id]` (`GoalDetailView.tsx`) — longer-horizon goals broken into milestones and tasks, with progress derived from whichever unit actually exists rather than tracked separately. Also hosts the "Upcoming To-Dos" backlog (future-dated standalone `Todo`s — see [todos.md](todos.md)) and is one of the two destinations `FABTaskSheet`'s "+ Task" flow can write to.

## Data model (`models/Goal.ts`)

```ts
Goal {
  userId, name, description: string | null,
  status: "active" | "complete" | "paused" | "abandoned" (default "active"),
  targetDate: string | null,   // YYYY-MM-DD — a plain string, never a Date; the model's own
                                // comment explains why: avoids UTC-midnight date-shift bugs
  progressPct: number (default 0, clamped 0-100),   // the manual fallback, see below
  outcomeMetric: { label, targetValue: number, unit } | null,
  outcomeLog: [{ _id, value: number, date: string, note: string | null }],
  milestones: [{
    _id, name, targetDate: string | null, order,
    complete: boolean (default false),   // derived — see below
    completedAt: Date | null,
    tasks: [{ _id, name, done: boolean, completedAt: Date | null,
              scheduledDate: string | null, scheduledTime: string | null,
              estimatedMinutes: number | null, note: string | null }]
  }],
  createdAt, updatedAt
}
```

`serializeGoal()` (same file) is the single choke point every route funnels its response through — it also attaches a `computedProgress` field that **isn't a real schema field**, just derived fresh at serialize time (see below).

## Progress: lowest available unit wins

`computeProgress()` (`models/Goal.ts`), called by `serializeGoal` on every read — never cached, never stored:

```
no milestones at all           → progressPct (the manual fallback)
milestones exist, no tasks     → milestones-complete / milestones-total
any task exists anywhere       → tasks-done / tasks-total, flattened across every
                                  milestone (not averaged per-milestone)
```

The "flattened across every milestone" detail matters: a goal with milestone A (2/2 tasks done) and milestone B (0/3 tasks done) reads as 2/5 = 40% overall — not an average of two 100%/0% milestones. `GoalDetailView`'s manual progress slider only appears when the goal has **zero** milestones and **zero** tasks — i.e. only when `progressPct` is actually the value in effect, consistent with the derivation order above.

`milestone.complete` is derived too, but **write-time-derived and persisted**, not recomputed at read time. One shared helper, `deriveMilestoneComplete(milestone)` (`models/Goal.ts`), runs after every task mutation (task `POST`/`PATCH`/`DELETE`, task moves, and `quick-task`). It sets `complete = tasks.length > 0 && tasks.every(t => t.done)`. It stamps `completedAt` only when the milestone newly becomes complete and clears it otherwise. A milestone left with zero tasks (its last task was deleted or moved away) resets to incomplete. The one documented exception — manually toggling `complete` is allowed only when a milestone has **zero** tasks — is enforced both server-side (`PATCH /api/goals/[id]/milestones/[milestoneId]`) and client-side (`GoalDetailView`'s `MilestoneCard`, whose checkbox is only interactive when `tasks.length === 0`).

## Outcome logging

`outcomeMetric` (label/target/unit) is set at creation via `AddGoalSheet`'s optional toggle, and can be changed or removed later in `EditGoalSheet`. Removing it hides the card but keeps `outcomeLog`.

Check-ins go through `POST /api/goals/[id]/outcome` (`{ value, date, note? }`). The server keeps `outcomeLog` sorted by date, so the last entry is always the latest reading. `GoalDetailView`'s `OutcomeCard` shows that latest value next to the target. A "+ Log" button opens an inline value/date/note form (date defaults to today, can't be in the future). Below it are the 5 most recent check-ins, each with a delete (✕, confirm) that calls `DELETE /api/goals/[id]/outcome?entryId=…`. No chart yet: the line chart with a target reference line from CLAUDE.md is still unbuilt.

## `/goals` — list + the Upcoming To-Dos backlog

`app/(app)/goals/page.tsx` is a thin server shell (auth redirect, `today`) — the goal list itself loads **client-side** via `GET /api/goals` in `GoalsView.tsx`, unlike goal *detail* (below), which loads server-side.

Two sections, in the order the API already sorts by status priority (`active < paused < complete < abandoned`): **Active**, then **Other**. Each `GoalCard` shows a status badge, a progress bar (`computedProgress`, colored by status: blue=active, olive=complete, amber=paused, dim=abandoned), a summary line that mirrors `computeProgress`'s own priority (`X/Y tasks`, else `X/Y milestones`, else `Z% done` or `"No milestones yet"`), and a due-date chip (Overdue / Due today / `Nd left` / `Due Mon D`). "New Goal" opens `AddGoalSheet`.

Below the goal list, this page also renders **"Upcoming To-Dos"** — every standalone `Todo` with `scheduledDate` strictly after today (`GET /api/todos?after=...`), via the same shared `TodoSection` component the Routines page uses (see [todos.md](todos.md) for the full carry-forward/visibility model — this page only ever shows the *future* slice of it). "+ Add Task" here opens `FABTaskSheet`.

## `/goals/[id]` — detail

`app/(app)/goals/[id]/page.tsx` loads the goal **server-side** (`GoalModel.findOne({_id, userId}).lean()`, `.catch(() => null)` so a malformed id renders a clean `notFound()` instead of a 500) and passes `serializeGoal(goal)` straight into `GoalDetailView` as `initialGoal`.

Shows: click-to-edit name; a status dropdown (plain `PATCH`, no confirmation or side effects like auto-archiving on any transition); a target-date chip ("Due …", "Overdue · …" in tobacco for an active goal past its date, or "+ Target date"); progress bar + percentage, with the manual slider surfacing only when it's the active progress source (see above); the description (or "+ Add description"); the `OutcomeCard` (see above); and the milestone list.

**Editing the goal**: a pencil in the sticky bar opens `EditGoalSheet` (`components/EditGoalSheet.tsx`). The target-date chip and the description open it too. It edits name, description, target date (clearable) and outcome metric (add/change/remove), and has a **Delete goal** button (`confirm()`, then hard `DELETE`, then back to `/goals`).

**Milestones**: each `MilestoneCard` header shows a task-gated completion checkbox, the name, a `done/total` + target-date line ("Overdue" in tobacco when past due and not complete), an edit pencil and expand/collapse. The pencil swaps the header for an edit form: name, target date (clearable), ▲/▼ reorder (`move` PATCH, disabled at either end), delete-with-confirm, Cancel/Save. Reorder and delete live only in edit mode to keep the header uncluttered. Below sits the inline `AddTaskForm` with an optional schedule date.

**Tasks**: each row is a checkbox (44px hit area) plus a tappable body showing the name (strikethrough when done), a `date · estimate` meta line, and the note (2 lines max). Tapping the body opens `EditGoalTaskSheet` (`components/EditGoalTaskSheet.tsx`): name, milestone picker (moves the task; shown only when the goal has 2+ milestones), scheduled date (clearable), estimated minutes, note, and delete. The old hover-reveal delete button is gone because it was invisible on touch screens.

The back button + goal name sit in a `position: sticky; top: 0` bar (not the shared `Header.tsx` — this page doesn't render that; the sticky bar is its own thing, but reuses the same full-bleed-`bg-bg`-with-centered-inner-content structure and `env(safe-area-inset-top)` handling) so they stay pinned above the scrolling milestone list; click-to-edit still works from inside it. The same bar carries an eye-icon toggle that client-side-filters `goal.milestones` down to `!complete` when on (`hideCompleted` component state — session-only, resets on reload, no new API param). If every milestone gets filtered out this way, a "show them" link replaces the normal empty-state copy so the list is never just silently blank. 

## Habit-goal linking — not built yet

`RoutineItem.scheduledDays`... no — `RoutineItem.linkedGoalId` exists in the schema, but `POST /api/routine-items` hardcodes it to `null` and never reads it from the request body — **there is currently no way to ever set it to a real goal id** through any API route, and nothing reads it even if it were set by hand in Mongo. This is stronger than "no adherence UI built on top of a working link" — the link itself can't be created at all yet. `HabitGoalLink` (the separate correlation model CLAUDE.md describes) doesn't exist anywhere in code; CLAUDE.md's own build checklist already marks it unchecked, so this is confirmation, not a discrepancy.

## Goal tasks vs. standalone Todos — a real seam, not an overlap

A "task" created via `FABTaskSheet` when a goal is selected goes to `POST /api/goals/[id]/quick-task` (pushed into that goal's `milestones[].tasks[]`, auto-creating a `"General"` milestone if none exists) — **not** into the `Todo` collection at all. There is no foreign key or shared id between the two; `models/Todo.ts` has no `goalId` field. Goal tasks with a `scheduledDate` are **never surfaced on the Routines Today view** — nothing in `RoutinesView.tsx`/`app/(app)/routines/page.tsx` queries `Goal.milestones[].tasks[]`, despite CLAUDE.md describing "Tasks appear in Today view between morning and evening routines" for exactly this case. Only standalone `Todo`s (the "no goal" branch of the same `FABTaskSheet` flow) appear there — see [todos.md](todos.md).

## API surface summary

Full request/response documentation lives in [`api/goals-api.md`](../api/goals-api.md). One inconsistency worth flagging at the feature level: `DELETE /api/goals/[id]` and `DELETE .../milestones/[milestoneId]` are **hard deletes** (unlike `RoutineItem`'s soft-delete-via-`isActive` convention used elsewhere in this app) — deleting a goal or a milestone removes it and its history permanently, with no undo.

## Files

- `models/Goal.ts` — schema, `computeProgress()`, `deriveMilestoneComplete()`, `serializeGoal()`.
- `app/api/goals/route.ts` — `GET` (list, status-sorted) / `POST` (create).
- `app/api/goals/[id]/route.ts` — `GET` / `PATCH` / `DELETE` (hard delete).
- `app/api/goals/[id]/milestones/route.ts` — `POST` (add milestone).
- `app/api/goals/[id]/outcome/route.ts` — `POST` (log check-in) / `DELETE ?entryId=` (remove one).
- `app/api/goals/[id]/milestones/[milestoneId]/route.ts` — `PATCH` (rename/reschedule/reorder/manual-complete-when-no-tasks) / `DELETE` (hard delete, cascades its tasks).
- `app/api/goals/[id]/milestones/[milestoneId]/tasks/route.ts` — `POST` (add task).
- `app/api/goals/[id]/milestones/[milestoneId]/tasks/[taskId]/route.ts` — `PATCH` (toggle/edit/move to another milestone) / `DELETE`.
- `app/api/goals/[id]/quick-task/route.ts` — adds a task to an auto-created/reused `"General"` milestone, skipping milestone selection; the goal-side destination for `FABTaskSheet`'s shared add-task flow.
- `app/(app)/goals/page.tsx` — thin server shell; goal list itself is client-fetched.
- `app/(app)/goals/[id]/page.tsx` — server-loads one goal, passes it to `GoalDetailView`.
- `components/GoalsView.tsx` — goal list (Active/Other), `AddGoalSheet`, and the embedded Upcoming To-Dos backlog.
- `components/GoalDetailView.tsx` — full detail page (`TaskRow`, `MilestoneCard`, `OutcomeCard`).
- `components/EditGoalSheet.tsx` — edit goal fields / delete goal.
- `components/EditGoalTaskSheet.tsx` — edit / move / delete a goal task.
- `components/FABTaskSheet.tsx` — the shared creation entry point for both goal tasks and standalone todos (see [todos.md](todos.md) for the todo side of this branch).

## Depends on

[`api/goals-api.md`](../api/goals-api.md) for the full route documentation. [`todos.md`](todos.md) for the standalone-todo backlog embedded on this page and the shared `FABTaskSheet` creation flow.
