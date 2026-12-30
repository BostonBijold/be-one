> **Keep this file updated after any code change in this area — do not let it drift from actual implementation.**

# Google Calendar: Schedule Accuracy + Work Write-back

> **Status (Dec 30 2026): Phases 1–3 (connection, schedule accuracy, `/work` write-back) and Part 4 (routines on Google + Day Plan timeline) BUILT, not yet verified against real Google. Release prep PLANNED.** Parts 1–4 below describe the code as built. As each phase ships, rewrite its section to match what was built and flag anything that changed.
>
> **Phase 1 files:** `models/CalendarConnection.ts`, `lib/google/token.ts` (scopes, `getGoogleAccount`, `saveCalendarGrant`, `getGoogleAccessToken`, `revokeCalendarGrant`), `lib/google/calendar.ts` (`googleCalendarFetch`, `listCalendars`), `lib/google/connection.ts` (`getCalendarStatus`, `disconnectCalendar`, `calendarErrorResponse`), `lib/calendar-actions.ts` (`connectGoogleCalendarAction` server action), `app/api/calendar/connection/route.ts`, `app/api/calendar/calendars/route.ts`, `components/GoogleCalendarCard.tsx` (mounted in `ProfileView`), the `events.signIn` hook in `lib/auth.ts`, and Calendar cleanup in `app/api/user/delete-account/route.ts`.
>
> **Phase 2 files:** `models/CalendarEvent.ts`, `models/EventMark.ts`, `lib/calendar/dates.ts` (time-zone helpers, `MARK_WINDOW_MS`), `lib/calendar/sync.ts` (`syncCalendarEvents`, `syncWindow`), `lib/calendar/events.ts` (`getDayEvents`, `getAccuracy`, `isWithinMarkWindow`), `listEvents` in `lib/google/calendar.ts`, `app/api/calendar/events/route.ts`, `app/api/calendar/events/mark/route.ts`, `app/api/calendar/accuracy/route.ts`, the event marking UI (originally `components/EventsSection.tsx` on Routines; now the event sheet on the Schedule page, see [`schedule.md`](schedule.md)), and `components/ScheduleAccuracyCard.tsx` (mounted at the top of `AnalyticsContent`).
>
> **Phase 3 files:** `lib/work/calendar-sync.ts`, `insertEvent`/`patchEvent`/`deleteEvent` in `lib/google/calendar.ts`, `getWorkCalendarId`/`hasCalendarConnection` in `lib/google/connection.ts`, four new fields plus a retry index on `models/work/WorkSession.ts`, hooks in the five `app/api/work/sessions/**` routes, and the admin-only work-calendar picker in `GoogleCalendarCard` (`canUseWork` prop).

Two features share one Google Calendar connection:

1. **Schedule accuracy.** Be One reads your Google Calendar and asks one question about each scheduled event: *did you keep it?* Routines cover the loose time boxes in a day. This covers things set for a specific time, like meetings or a weekly finance review. Version 1 is a simple mental checklist in the spirit of Franklin's virtues. You can mark events later, and the goal is steady improvement, not a perfect score.
2. **Work write-back.** `/work` sessions are written to a Google calendar you choose. This replaces the separate OAuth client planned in `work-spec.md` Phase 2 (see "Changes to the work spec" below).

Source: the product brief "Be One: Calendar connection and schedule accuracy" (Dec 29 2026), plus the decisions recorded below.

---

## Decisions

| Question | Decision |
|---|---|
| Who can connect? | **Google sign-in accounts only.** Email/password accounts never see the connect button, the Events section or the accuracy card. |
| OAuth client | **Reuse the existing Auth.js Google provider** (`AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET`). Calendar access is an extra consent step, not part of normal sign-in. |
| Scopes | `calendar.events` (read + write events) and `calendar.calendarlist.readonly` (to list calendars for the pickers). Write access is requested from the start, so turning on `/work` write-back never needs a second reconnect. |
| Token storage | The Auth.js `accounts` collection the MongoDB adapter already uses (`access_token`, `refresh_token`, `expires_at`, `scope`). No separate token collection. |
| "On time" | Your own yes/no. No minute tracking in v1. |
| Marks | **Yes** (there on time), **No**, **Cancelled**. |
| Repeatable vs one-off | An event that repeats in Google (has `recurringEventId`) is repeatable. Everything else is a one-off. |
| Accuracy formula | `Yes ÷ (Yes + No)`, **repeatable events only**. Cancelled counts neither way, like a rest day. One-offs are tracked in history but not scored. |
| How improvement is shown | This week's accuracy next to last week's. Weeks run Monday–Sunday in the user's time zone, matching virtue rotation. |
| Unmarked events | Left out of the score. The count of unmarked past events is shown beside it. |
| Marking window | From the event's start time until **7 days** after it. Future events show, but their mark buttons are disabled. |
| Event moved or removed in Google | Follow Google: show the new time, and drop removed events. **Marks are frozen**: a mark keeps the title and time it had when you made it, so later edits in Google never rewrite history. |
| Cancelled by Google | A series occurrence that Google reports as cancelled shows as Cancelled automatically, with no mark needed. A mark you already made wins over a later cancellation in Google. |
| Which events appear | `default` and `focusTime` events from the calendars you pick. All-day events, events you declined, and events Be One itself wrote (work sessions) are skipped. |
| Routines | Not affected. Events don't count toward the Today X/Y progress counter, and routines don't count toward accuracy. |
| Event creation | Done in Google Calendar only. Be One v1 never creates, edits or deletes events for schedule accuracy. Only `/work` writes. |

---

## Part 1: Shared Google connection

### Connect flow

- **Sign-in is unchanged.** Default Google sign-in still asks only for profile info. Putting Calendar scopes there would show every new user a calendar consent screen just to log in, and would tie login to Google's verification review.
- **Connect button.** A "Connect Google Calendar" card on `/profile` (also linked from the Events section when you aren't connected) calls Auth.js `signIn("google", …)` with these authorization params:
  ```
  scope:                  "openid email profile https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly"
  access_type:            "offline"     // needed to get a refresh_token
  prompt:                 "consent"     // forces Google to issue a fresh refresh_token
  include_granted_scopes: "true"
  login_hint:             <session email>   // steers the user to the account they're signed in with
  ```
  `redirectTo` goes back to `/profile`.
- **Only Google accounts see it.** "Has Google" means there is an `accounts` document with `{ userId, provider: "google" }`. The server decides this, not the client.

### Saving tokens (`lib/auth.ts` `events.signIn`)

Auth.js only writes tokens when it **first** links an account. On later sign-ins with an already-linked Google account, the adapter does **not** update `access_token`/`refresh_token`/`scope`, so the Calendar-scoped tokens from the connect flow would be thrown away. The fix:

- In `events.signIn({ user, account })`, when `account.provider === "google"` and `account.scope` includes `calendar.events`, run `updateOne` on `accounts` matching `{ provider: "google", providerAccountId: account.providerAccountId }` and set `access_token`, `expires_at`, `scope`, and `refresh_token` (only when present, since Google omits it on some grants). Then upsert `CalendarConnection` with `needsReconnect: false`.
- **Never log tokens.** `lib/auth.ts` logs heavily today, so the new code must log only booleans and ids.
- **Wrong-account guard.** If the Google account picked during connect isn't the one already linked to this user, Auth.js will either sign in as that other user or raise `OAuthAccountNotLinked`. `login_hint` makes this unlikely. The Profile card should also show the connected Google email so a mismatch is obvious.

### Token helper (`lib/google/token.ts`)

`getGoogleAccessToken(userId): Promise<string>`

- Reads the user's Google `accounts` doc (`userId` is an ObjectId there).
- If the stored token is still valid for more than 60 seconds (`expires_at * 1000 > now + 60s`), returns `access_token`.
- Otherwise it POSTs to `https://oauth2.googleapis.com/token` with `grant_type=refresh_token`, saves the new `access_token`/`expires_at`, and returns it.
- If Google answers `invalid_grant` (refresh token revoked or expired), it sets `CalendarConnection.needsReconnect = true` and throws `CalendarReconnectError`. Routes turn that into a `409 { error: "reconnect_required" }`, and the UI shows a Reconnect button.
- If the stored `scope` lacks `calendar.events`, it throws `CalendarNotConnectedError` without calling Google.

> **Testing-mode caveat** (from `work-spec-corrections.md`): while the OAuth app's publishing status is "Testing," Google refresh tokens expire after **7 days**. Expect a weekly reconnect until the app is published, which is why the reconnect state is a first-class UI state, not an error page.

**As built, also:** `hasCalendarScope` requires **both** scopes. `getCalendarStatus` reports `needsReconnect` when settings exist but the stored scope no longer has Calendar access. If a user somehow has two linked Google accounts, `getGoogleAccount` prefers the one with Calendar scopes. On first connect, `readCalendarIds` defaults to `[googleEmail]`, since a Google account's primary calendar id is its email address.

### Calendar client (`lib/google/calendar.ts`)

A thin `fetch` wrapper around the Calendar v3 REST API. Don't add the `googleapis` package: it's large, and we need only five calls.

- `listCalendars(userId)` calls `GET /users/me/calendarList` and returns `{ id, summary, primary, accessRole, backgroundColor }`.
- `listEvents(userId, calendarId, { timeMin, timeMax })` calls `GET /calendars/{id}/events` with `singleEvents=true`, `showDeleted=true`, `eventTypes=default&eventTypes=focusTime` and `maxResults=250`, and follows `nextPageToken`.
- `insertEvent`, `patchEvent` and `deleteEvent` are used only by `/work`.

All of them get their token from `getGoogleAccessToken` and retry once after forcing a refresh if Google returns 401.

### `CalendarConnection` model (`models/CalendarConnection.ts`)

Per-user settings. Token data stays in `accounts`.

```ts
CalendarConnection {
  userId: string,                 // unique
  googleEmail: string,            // shown on the Profile card
  readCalendarIds: string[],      // calendars schedule accuracy reads; default [primary] on first connect
  workCalendarId: string | null,  // where /work writes; null = write-back off
  needsReconnect: boolean,
  lastSyncedAt: Date | null,      // throttles event sync
  connectedAt: Date,
}
```

### Connection API

| Route | Purpose |
|---|---|
| `GET /api/calendar/connection` | `{ eligible, connected, needsReconnect, googleEmail, readCalendarIds, workCalendarId }`. `eligible` = has a Google account. |
| `GET /api/calendar/calendars` | The Google calendar list for the pickers. `writable` = `accessRole` of `owner` or `writer`. |
| `PATCH /api/calendar/connection` | `{ readCalendarIds?, workCalendarId? }`. `workCalendarId` must be writable and is admin-only, since `/work` is admin-only. |
| `DELETE /api/calendar/connection` | Disconnect: revokes the token at `https://oauth2.googleapis.com/revoke`, strips Calendar tokens/scope from `accounts` (leaving the doc so Google sign-in still works), deletes `CalendarConnection` and the `CalendarEvent` cache. **Keeps `EventMark` history.** |

### Profile UI

A "Google Calendar" card on `/profile`, rendered only when `eligible`:

- **Not connected:** short explanation plus a Connect button.
- **Connected:** the Google email, a "Calendars to track" checklist (each toggle saves at once), and Disconnect behind an inline confirm step. The admin-only "Write /work sessions to" picker arrives with Phase 3. `PATCH` already accepts `workCalendarId`.
- **Needs reconnect:** a tobacco warning row with a Reconnect button that runs the same connect flow.

---

## Part 2: Schedule accuracy

### Sync strategy: windowed re-fetch, not sync tokens

The brief suggested Google's incremental `syncToken`. **v1 doesn't use it:** a sync token can't be combined with `timeMin`/`timeMax`, and `singleEvents=true` without a time window expands infinite series without limit. Instead:

- **Window:** from the earlier of (start of last week, today − 7 days) to the end of tomorrow, in the user's time zone. This covers everything the accuracy card and the marking window can show, about 2–3 weeks.
- **Trigger:** `GET /api/calendar/events` syncs first if `lastSyncedAt` is more than 2 minutes old (`?refresh=1` forces it). No webhooks, no cron.
- **Reconcile:** for each read calendar, upsert every returned occurrence into `CalendarEvent`. Occurrences in the window that Google no longer returns are deleted from the cache. A `status: "cancelled"` occurrence is stored as cancelled, not deleted.
- **Filtering at sync time:** skip all-day events (`start.date` without `start.dateTime`), events where the `self` attendee has `responseStatus: "declined"`, and events with `extendedProperties.private.beOneSource` set (written by `/work`).
- **Cost:** a few list calls per page load at most, well within free quota.

Using `syncToken` with a pinned window is a possible later optimization. It isn't needed at single-user scale.

**As built, also:**
- **Event types** are filtered in code (keep `default`/`focusTime`) rather than with Google's `eventTypes` param, because minimal cancelled instances may not carry an `eventType`.
- **Cancelled instances** of a series are often minimal (id, status, `recurringEventId`, `originalStartTime`). They're upserted with `originalStartTime` as `start`, and keep their previously cached title. If never cached before, the title is "(Cancelled event)".
- **A cancelled one-off** (no `recurringEventId`) means the event was deleted, so it's dropped.
- **Untracked calendars:** every sync first deletes cache rows for calendars no longer in `readCalendarIds`, even when throttled.
- **Failed calendars:** a calendar that fails with a Google API error (deleted, access removed) is skipped, and its cache rows are left alone. The response sets `syncError: true`. Reconnect errors still propagate.
- **Accuracy route sync:** `GET /api/calendar/accuracy` also runs the throttled sync, so its unmarked count is current.

### `CalendarEvent` model: cache that follows Google

```ts
CalendarEvent {
  userId: string,
  calendarId: string,
  googleEventId: string,          // the instance id (unique per occurrence with singleEvents=true)
  recurringEventId: string | null,
  isRepeatable: boolean,          // recurringEventId != null
  title: string,
  start: Date, end: Date,
  date: string,                   // YYYY-MM-DD of start, in the user's tz at sync time
  status: "confirmed" | "tentative" | "cancelled",
  eventType: "default" | "focusTime",
  syncedAt: Date,
}
```
Indexes: unique `{ userId, calendarId, googleEventId }`, plus `{ userId, date }`.

### `EventMark` model: frozen history

```ts
EventMark {
  userId: string,
  calendarId: string,
  googleEventId: string,
  recurringEventId: string | null,
  isRepeatable: boolean,          // snapshot
  title: string,                  // snapshot
  scheduledStart: Date,           // snapshot — when the event was scheduled at mark time
  scheduledEnd: Date,             // snapshot
  date: string,                   // YYYY-MM-DD, snapshot; drives which week it scores in
  mark: "yes" | "no" | "cancelled",
  markedAt: Date,
}
```
Index: unique `{ userId, calendarId, googleEventId }`.

Marks live in their own collection so that re-syncing, dropping a removed event, or disconnecting never touches history.

### Events API

| Route | Purpose |
|---|---|
| `GET /api/calendar/events?date=YYYY-MM-DD&tz=<IANA>` | Syncs if stale, then returns that day's events sorted by start: `{ events: [{ calendarId, googleEventId, title, start, end, isRepeatable, status, mark, markable }], needsReconnect }`. A marked event Google later removed is still returned, from its snapshot, flagged `removed: true`. |
| `PUT /api/calendar/events/mark` | `{ calendarId, googleEventId, mark: "yes" \| "no" \| "cancelled" \| null }`. The event must be in the cache, `start <= now`, and `now - start <= 7 days`; otherwise `400 { error: "outside_window" }`. `null` clears the mark. Writes snapshots from the cache. |
| `GET /api/calendar/accuracy?tz=<IANA>` | `{ thisWeek: { yes, no, cancelled, unmarked, pct }, lastWeek: { … } }`. `pct` is `null` when `yes + no === 0`. |

**Accuracy query:** count `EventMark` docs with `isRepeatable: true` whose `date` falls in the week. `unmarked` = repeatable, non-cancelled `CalendarEvent`s in the week with `start <= now` and no mark.

### Today view (Routines page) — SUPERSEDED

> **Moved Dec 30 2026.** Events and their Yes / No / Cancelled marking now live on the Schedule page's hour grid and event sheet ([`schedule.md`](schedule.md)). `EventsSection` was deleted and Routines shows no calendar data. The rules below (states, marking window, reconnect) still apply there; the placement doesn't.


- **Events section**, placed after the Todos block (between the Morning and Afternoon groups), shown only when connected and the day has events. It uses the date navigator's selected date.
- **Rows:** start time (mono), title, a small repeat icon for repeatable events, and a three-way segmented control (Yes / No / Cancelled) with ≥44px tap targets.
- **States** follow the routine card conventions: Yes = olive border, No = burgundy border, Cancelled = blue-muted border. Unmarked is a plain card. Google-cancelled rows show "Cancelled" in `dim` with no controls.
- **Disabled controls:** future events, and events older than 7 days, show disabled controls with a `t-meta` hint ("Can mark after it starts" / "Marking window closed").
- **Reconnect:** when a reconnect is needed, the section collapses to one tobacco row: "Calendar disconnected — Reconnect".
- No new data loading in the server component. The section fetches client-side so a slow Google call never blocks the Routines page render.

### Analytics

A "Schedule accuracy" card: this week's % next to last week's %, the change between them (olive if up, tobacco if down), the Yes/No/Cancelled counts, and "N unmarked." It shows "—" when there's nothing to score. The card is Monday–Sunday regardless of the 7d/30d toggle.

---

## Part 3: `/work` write-back

### Behavior

- **Active only when** the user is an admin (as `/work` already requires), connected, and has a non-null `workCalendarId`. Otherwise every hook is a no-op.
- **One Google event per session.** The title is the session `label`. The description is the session `notes`. `extendedProperties.private = { beOneSource: "work", beOneSessionId }` so schedule accuracy can skip it.
- **Break sessions (`isBreak: true`) are not written**, per the work spec's default. A setting to include them can come later.

| Route (existing) | Google call |
|---|---|
| `POST /api/work/sessions/start` | `insertEvent` with `end = start + 15 min` as a placeholder (Google requires an end time) |
| `POST /api/work/sessions/[id]/stop` | `patchEvent` to set the real end time |
| `POST /api/work/sessions` (manual entry) | `insertEvent` with the real start and end |
| `PATCH /api/work/sessions/[id]` | `patchEvent` with the new times, label and notes. If `isBreak` flipped, insert or delete instead. |
| `DELETE /api/work/sessions/[id]` | `deleteEvent`. Google returning 404/410 counts as success. |

**As built:**
- **One reconcile function.** `syncSessionToCalendar(userId, sessionId)` makes the session's Google event match the session: delete it if the session became a break, patch it if it exists, create it if write-back is on and none exists, otherwise do nothing. Every route calls this same function, so start, stop, edit, manual entry and retry share one code path.
- **Existing events follow their session.** They keep being patched in their own calendar, even after write-back is turned off or pointed at a different calendar.
- **Running placeholder end** is `max(start + 15 min, now)`, so an edit or retry while running never writes an end in the past.
- **Reminders** are off on written events (`reminders.useDefault: false`), so there's no notification for an event that already started.
- **Concurrent creates.** The create path claims the session with a conditional update (`googleCalendarEventId: null`). If another call won, the duplicate event is deleted.
- **Disconnected or reconnect-needed errors** mark the session `pending` without using up a retry attempt. If there's no connection at all and nothing was ever written, the state is just `null`.

### Session fields (`models/work/WorkSession.ts`)

```ts
googleCalendarId: string | null,
googleCalendarEventId: string | null,
calendarSyncState: "synced" | "pending" | "failed" | null,   // null = write-back off when the session was saved
calendarSyncAttempts: number,                                // failed after 3
```

### Failure handling: the session always wins

- Save the session to Mongo first, then call Google. A Google failure never fails or rolls back the work request.
- The Google call is **awaited with a ~3 s timeout**, not fire-and-forget: Vercel can freeze a serverless function after the response is sent, and Next 14 has no `after()`.
- On failure or timeout, set `calendarSyncState: "pending"`. `GET /api/work/sessions` retries up to 5 pending sessions for the user on each load, and gives up (`"failed"`) after 3 attempts per session. Store the count as `calendarSyncAttempts`.
- **Deletes:** if the Google delete fails, the session is already gone, so the event becomes an orphan in Google. That's acceptable in v1, since it's a visible block you can delete by hand. Logged, not retried.
- **Edits made in Google are not pulled back.** Reverse sync stays a Phase 5 idea in the work spec.

### Changing `workCalendarId`

Only new sessions go to the new calendar. Existing events stay where they are, which is why each session stores its own `googleCalendarId`.

### Isolation

`/work` currently imports only `lib/mongoose.ts`, `lib/auth.ts` and `lib/admin.ts` from the rest of the app. This adds `lib/google/*` as a fourth allowed import, and that dependency must stay one-way (`lib/google` never imports from `lib/work`). Write-back lives in `lib/work/calendar-sync.ts` and is called from the work routes.

### Changes to the work spec

- **R8** ("Google Calendar is fully separate … Do not add the Calendar scope to the existing Auth.js Google provider") is **superseded** by this doc: one shared connection through the Auth.js Google provider, tokens in `accounts`, no `/api/work/calendar/**` routes.
- **Phase 2's** "refresh token stored encrypted in its own collection" is superseded too. See "Token encryption" under Open items.
- Everything else in Phase 2 stands: one event per session, breaks off by default, `googleCalendarEventId`/`googleCalendarId` on the session.

---

## Part 4: Routines on Google Calendar + Day Plan timeline

Added Dec 30 2026 so you can see how your planned routines line up with your calendar, both inside Be One and in Google.

**Decisions (Boston, Dec 30 2026):**
- **The app owns routine events.** The routine's start time and items in Be One are the truth. Edits made to these events in Google are overwritten on the next sync.
- **One block per routine,** e.g. "Morning Routine" 7:00–8:15, with the items listed in the description. Not one event per item.
- **The lined-up view is a Day Plan timeline** at the top of the Today view.

### Shared duration rule (`lib/routine-plan.ts`)

A routine group's planned block on a given weekday runs from its `startTime` for the sum of `projectedMinutes` of its **active, timed** items scheduled that weekday. Checkbox items take no time, matching `RoutineGroupCard`'s total. The timeline and the Google write-back both use this one file, so they can't disagree. Groups with no `startTime`, and the Habits group, appear in neither.

### Write-back to Google (`lib/calendar/routine-sync.ts`)

- **Setting:** "Show routines on" on the Profile card, open to every connected user, not just admins. It sets `CalendarConnection.routineCalendarId`. The picker lists writable calendars only, plus Off.
- **Weekly repeating events.** `weeklySeries` groups weekdays that run the identical set of timed items. Each group becomes one weekly repeating Google event (`RRULE:FREQ=WEEKLY;BYDAY=…`). For example, Mon/Wed/Fri at 70m with a workout, Tue/Thu at 25m without, and Sun at 20m become three series. Days with no timed items get no event.
- **Time zone.** Events need an IANA time zone. The client's zone is saved on `CalendarConnection.timeZone` whenever the events route or the settings PATCH sends one.
- **When it syncs.** There's no hook in every routine-editing route. Instead `reconcileRoutineEvents(userId, tz)` runs on each `GET /api/calendar/events` (every Today load and date change) and when the setting changes. When nothing changed, it only reads the database. Two signatures are stored per group on `RoutineCalendarLink`:
  - **Timing** (calendar, time zone, start time, days and durations). When it changes, each old series is ended at the end of yesterday (`UNTIL`), so past occurrences stay in Google as history. A series that hasn't started yet is deleted. New series then start today, or on the next matching weekday. Progress is saved after each step, so a failure part-way never leaves events Be One has lost track of.
  - **Content** (title and item list). When only this changes, the existing series are patched in place. No new series is created.
- **Overlap guard.** A per-group `lockedUntil` field on `RoutineCalendarLink` (30 s) keeps two overlapping requests from creating duplicate series. The link is re-read once the lock is held.
- **Tagging and reminders.** Events are tagged `extendedProperties.private.beOneSource = "routine"`, so schedule accuracy skips them: routines keep their own tracking. Reminders are off.
- **Deleted groups.** When a group is deleted, its series are ended on the next sync and its link is removed.
- **Disconnect and account deletion** go through `lib/calendar/disconnect.ts` (`disconnectCalendarFully`). It ends every routine series first, while the token still works, then runs the normal disconnect. That code is kept out of `lib/google/connection.ts` so `/work`, which imports that file, never loads routine models.
- **Failures.** A Google API error on one group is logged and retried on the next Schedule load (any `GET /api/calendar/events`). Reconnect errors surface the usual reconnect state.

### Day Plan timeline (`components/DayTimeline.tsx`) — REMOVED

> **Replaced Dec 30 2026** by the Schedule page ([`schedule.md`](schedule.md)), which puts routines and events in one shared column set rather than two lanes. `DayTimeline` was deleted. The notes below are history.


- **Placement:** at the top of the Today view, above the routine groups. It renders only when Calendar is connected and the day has at least one timed routine or event. It can be hidden with the Hide/Show toggle, which isn't remembered.
- **Layout:** an hour-by-hour strip with routine blocks in the left lane (olive edge) and calendar events in the right (blue edge). Overlapping events share their lane side by side.
- **Overlaps:** an event that overlaps a routine block gets a tobacco border and an "Overlaps Morning Routine" line, and the header shows "N overlaps."
- **Times shown:** planned times only. No actual times from logs yet. A "now" line appears when viewing today.
- **Data:** `lib/useCalendarDay.ts` did the one `/api/calendar/events` fetch. It's now used by `ScheduleView`.

### Known gaps

- Routine events in Google aren't updated the moment you edit a routine. They catch up on the next Today load, which usually happens right away since editing routines happens on that page.
- **Weekly-cadence items** (counted per week rather than fixed to specific days) only follow `scheduledDays`.
- **Skipped days aren't reflected.** A rest day or a missed routine still shows its block in Google. Google shows the plan, not what happened.

## Setup, privacy and account deletion

### Google Cloud (manual, Boston)

1. Enable the **Google Calendar API** in the existing Cloud project, the same one that owns `AUTH_GOOGLE_ID`.
2. Add `calendar.events` and `calendar.calendarlist.readonly` to the OAuth consent screen's scopes.
3. Keep yourself listed as a test user while the app is in Testing.
4. **Before public release:** submit for verification. Both scopes are sensitive, so the submission needs a written justification and a demo video covering **both** schedule accuracy (read) and `/work` write-back (write).

No new environment variables. The feature reuses `AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET`.

### Privacy

- **`app/privacy/page.tsx`:** describe the Calendar data read and written, what's stored (event title and times, your marks), and that nothing is shared. Add Google's **Limited Use** disclosure, which verification requires for sensitive scopes.
- **App Store Connect App Privacy answers:** add calendar data (event titles/times), linked to the user and not used for tracking.

### Account deletion (`app/api/user/delete-account/route.ts`)

Revoke the Google token (best effort), then purge `CalendarConnection`, `CalendarEvent` and `EventMark` by `userId`. (The existing route already deletes `accounts`.) **Done:** the route deletes `EventMark`s alongside the other collections, then calls `disconnectCalendar` (revoke, drop `CalendarConnection` and the `CalendarEvent` cache) before deleting `accounts`. Plain Disconnect also clears the cache but keeps `EventMark` history.

> Spotted while planning: that route doesn't delete `worksessions` or `workcategories` either. It's admin-only data today, but it should be fixed in the same change.

---

## Edge cases

| Case | Handling |
|---|---|
| Event moved after marking | Today view shows the new time. The mark keeps its original `scheduledStart`/`date` snapshot, so the score doesn't move. |
| Event moved before marking | Follows Google. It just shows at the new time. |
| Whole series deleted | Unmarked occurrences drop out of the cache. Marked ones keep their history and show as `removed` on their day. **As built:** with `showDeleted`, Google may report the instances as cancelled instead of omitting them. They then show as "Cancelled in Google" (unscored), not as dropped. |
| Single occurrence cancelled in Google | Shows as Cancelled automatically. Not scored, not counted as unmarked. |
| Time zone change / travel | `date` is computed from the `tz` the client sends at sync time. Each sync recomputes `date` for cached events. Marks keep the `date` they had when marked. |
| Overlapping events | All are listed in start order and marked independently. No conflict logic in v1. |
| Calendar removed from "Calendars to track" | Its cache rows are deleted on the next sync. Its marks stay in history and still count toward past weeks. On its day, a marked event shows read-only as "No longer in your tracked calendars." |
| Declined after accepting | Next sync skips it, so it drops from the cache. An existing mark stays. |
| Refresh token expires (Testing 7-day limit) | `needsReconnect` is set. The Today section, the Profile card and `/work` all keep working without Calendar. `/work` sessions queue as `pending` and sync after reconnect. |
| Connect picks a different Google account | Prevented by `login_hint`, made visible by showing `googleEmail` on the card. See "Saving tokens." |

---

## Build order

Each phase ships on its own and is verified before the next one starts.

1. **Connection.** Cloud setup, `events.signIn` token saving, `lib/google/token.ts`, `lib/google/calendar.ts` (list calls only), `CalendarConnection`, the connection API and the Profile card.
   *Verify:* connect from desktop **and** the iOS Simulator (the OAuth flow runs inside the WebView, see `project-structure.md` "iOS Native Shell"); force-expire `expires_at` and confirm a refresh; revoke access at myaccount.google.com and confirm the reconnect state; disconnect.
2. **Schedule accuracy.** `CalendarEvent`/`EventMark`, the sync, the events/mark/accuracy routes, the Today Events section and the Analytics card.
   *Verify:* a recurring and a one-off event, moving an event after marking, cancelling one occurrence in Google, deleting a series, and the 7-day window boundary.
3. **`/work` write-back.** WorkSession fields, `lib/work/calendar-sync.ts`, hooks in the five routes, retry on list, and the work-calendar picker.
   *Verify:* start/stop/edit/delete/manual entry each show up correctly in Google; a break isn't written; simulate a Google failure and confirm the session still saves and later syncs; work events don't appear in the Today Events section.
4. **Release prep.** Privacy policy, App Privacy answers, account-deletion purge and the verification submission.

### Docs to update as each phase ships

- This file: replace plan language with what was built.
- `docs/project-structure.md`: folder map (`lib/google/`, new models, `app/api/calendar/`), the feature index line, and the `/work` isolation sentence.
- `docs/features/work.md`: write-back behavior and the new allowed import.
- `docs/features/work-spec.md`: R8/Phase 2 already point here (done with this plan).
- `docs/features/analytics.md` and `docs/features/routines.md`: the new card and the Events section.

---

## Open items (defaults chosen, change if wanted)

- **Token encryption.** Auth.js stores Google tokens in plaintext in `accounts`, which is true of the sign-in tokens today. The default is to leave it for v1 and revisit before public release, when a write-capable Calendar token makes it worth adding an encryption key env var and wrapping the adapter.
- **Dedicated "Be One Work" calendar.** The default is to pick an existing writable calendar. Google's `calendar.app.created` scope would let Be One create and own its own calendar, which would be cleaner but adds a third scope to the review.
- **Events section placement.** The default is after Todos. It's easy to move once it exists.
- **Category color → Google event color.** Not in v1.
