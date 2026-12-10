> **Keep this file updated after any code change in this area — do not let it drift from actual implementation.**

# Goals API

Covers goals, milestones, and tasks — the data behind [features/goals.md](../features/goals.md). The task-creation shortcut here (`quick-task`) is also the goal-side destination of `FABTaskSheet`'s shared add-task flow, documented alongside its other destination (standalone `Todo`s) in [todos.md](../features/todos.md).

**Auth**: every handler follows the same pattern used throughout this app — NextAuth session (`session.user.id`), falling back to a hardcoded dev user only when `SKIP_AUTH === "true"`, `401` otherwise — every query additionally scoped to `{ _id, userId }` so cross-user access 404s rather than leaking.

## `GET /api/goals`

Returns every goal for the user, sorted `createdAt: -1` then re-sorted by status priority (`active(0) < paused(1) < complete(2) < abandoned(3)`). Response: array of `serializeGoal` output (see [goals.md](../features/goals.md#data-model-modelsgoalts) for the shape, plus the derived `computedProgress` field).

## `POST /api/goals`

Request body: `{ name, description?, targetDate?, outcomeMetric? }`. `400` if `name` is missing/blank. Creates with `status: "active"`, `progressPct: 0`. `outcomeMetric` can also be changed or removed later via `PATCH` (sent by `EditGoalSheet`). Response: `201` + serialized goal.

## `GET /api/goals/[id]`

Single goal, scoped to the user. `404` if not found.

## `PATCH /api/goals/[id]`

Request body: any subset of `{ name, description, status, targetDate, progressPct, outcomeMetric }`. `progressPct` is clamped to `[0, 100]`. **`status` is not validated against the enum before writing** — any string is passed straight into the `$set`; Mongoose's own schema-level enum validation is the only backstop. `outcomeMetric: null` removes the metric (existing `outcomeLog` entries are kept). `EditGoalSheet` sends `name`, `description`, `targetDate` (`null` to clear) and `outcomeMetric` together. Response: serialized goal.

## `DELETE /api/goals/[id]`

**Hard delete** (`GoalModel.deleteOne`) — unlike `RoutineItem`'s soft-delete convention elsewhere in this app, this permanently removes the goal and everything nested in it (milestones, tasks, outcome log). No undo. Sent by `EditGoalSheet`'s delete button (after a `confirm()`).

## `POST /api/goals/[id]/outcome`

Request body: `{ value: number, date: "YYYY-MM-DD", note? }`. `400` if `value` isn't a finite number or `date` isn't `YYYY-MM-DD`. Pushes onto `outcomeLog`, then re-sorts the array by `date` ascending, so `outcomeLog[last]` is always the latest reading, even for a back-dated entry. Response: `201` + serialized goal.

## `DELETE /api/goals/[id]/outcome?entryId=…`

Removes one check-in (`400` without `entryId`). Response: serialized goal.

## `POST /api/goals/[id]/milestones`

Request body: `{ name, targetDate? }`. Appended at `order: milestones.length`, `complete: false` always at creation. Response: serialized goal (with the new milestone in it).

## `PATCH /api/goals/[id]/milestones/[milestoneId]`

Request body: any subset of `{ name, targetDate, complete, move }`. `targetDate` is stored as the plain `YYYY-MM-DD` string (`null`/`""` clears it). This was fixed in Dec 2026: it used to be written as `new Date(...)` into the String field, which rendered as "Invalid Date". `complete` is only honored when the milestone currently has zero tasks (see [goals.md](../features/goals.md#progress-lowest-available-unit-wins)) — sent for a milestone with tasks, it's silently ignored. `move: "up" | "down"` swaps the milestone with its neighbour in the array and renumbers every milestone's `order` to its array index. A move past either end does nothing.

## `DELETE /api/goals/[id]/milestones/[milestoneId]`

`goal.milestones.pull(...)` — hard-removes the milestone subdocument and every task nested inside it (no separate task cleanup needed; they're embedded, not a separate collection).

## `POST /api/goals/[id]/milestones/[milestoneId]/tasks`

Request body: `{ name, scheduledDate?, scheduledTime?, estimatedMinutes?, note? }`. Recomputes and persists `deriveMilestoneComplete` (shared helper in `models/Goal.ts`) on the parent milestone after pushing (a task is never added pre-marked done, so this normally just confirms the milestone stays incomplete).

## `PATCH /api/goals/[id]/milestones/[milestoneId]/tasks/[taskId]`

Request body: any subset of `{ done, name, scheduledDate, scheduledTime, estimatedMinutes, note, milestoneId }`. Every PATCH re-runs `deriveMilestoneComplete` on the parent milestone afterward — this is how completing every task in a milestone flips `milestone.complete` to `true`. A `milestoneId` different from the URL's moves the task (with its other edits applied) into that milestone of the same goal (`404` if it doesn't exist), and both milestones are re-derived. Sent by `EditGoalTaskSheet`.

## `DELETE /api/goals/[id]/milestones/[milestoneId]/tasks/[taskId]`

`milestone.tasks.pull(...)`, then `deriveMilestoneComplete`. Deleting (or moving away) a milestone's last task resets it to incomplete, so it becomes manually toggleable again.

## `POST /api/goals/[id]/quick-task`

Request body: `{ name, scheduledDate?, estimatedMinutes? }`. Finds-or-creates a milestone literally named `"General"` and pushes the task there — the shortcut for adding a task without picking a milestone first, and the goal-side destination of `FABTaskSheet`'s shared creation flow (see [todos.md](../features/todos.md)).

Calls `deriveMilestoneComplete` after pushing, so adding a task to an already-complete `"General"` milestone reopens it.

> ⚠️ **Known issue**: this route returns a bare `{ ok: true }` (`201`) rather than `serializeGoal(...)` like every other write route here, so the caller can't get the updated goal back without a separate fetch.

## Consumed by

[`features/goals.md`](../features/goals.md).
