> **Keep this file updated after any code change in this area — do not let it drift from actual implementation.**

# Schedule (home)

The center bottom-nav button. One hour-by-hour grid for the day, holding both **routines** (timed routine groups) and **Google Calendar events**. It's the app's home page: `/`, sign-in, `/welcome` and the logged-in redirect from public pages all land here. Built Dec 30 2026, replacing the Day Plan strip and the Events list that briefly sat on the Routines page. Boston chose the hour-grid layout (option B) over an agenda list after trying both in a clickable mockup.

## Layout (`components/ScheduleView.tsx`)

- **Top of the page:** Header, then the date navigator (7 days back), then a "Schedule" label row with an overlap count and a Refresh link (calendar connected only).
- **Banners:** a reconnect banner when Google needs reconnecting, and a "Couldn't reach one of your calendars" note after a partial sync.
- **Anytime row:** groups with no start time, and the Habits group, can't be placed by time. They're summarised in one "Anytime: …" row that links to Routines.
- **The grid:** 1.1 px per minute. It always covers 6 AM–9 PM and widens to fit any earlier or later block (`gridRange`). Routines and events share **one** set of columns (`lib/schedule-layout.ts`'s `layoutBlocks`): blocks that overlap sit side by side within their cluster, everything else is full width. There are no separate lanes, which is what made the old Day Plan strip feel like two different things.
- **Routine blocks** (`bg-olive-wash`, olive border):
  - name, plus "start time · done/total done", "In progress" or "Done"
  - a **Start** button that becomes **Resume** (amber) once started; today only, hidden when the routine is complete
  - when a block is too cramped (a narrow column and under 60 px tall), the buttons and chips are dropped and the block itself is the tap target
- **Event blocks** (`bg-blue-wash`, blue border, or a tobacco border when it overlaps a routine):
  - title, plus the start time or "Overlaps Morning Routine"
  - a chip: Kept / Missed / Cancelled once marked, "Mark" when markable
  - Google-cancelled events are struck through
- **Overlap wording** uses `text` with a tobacco warning icon rather than tobacco text, since tobacco on the washes is only ≈4.3:1.
- **Now line:** a burgundy-light line when viewing today. The page scrolls it into view on load, one frame later because the app layout resets scroll on each route change.

## Sheets

- **Routine:** the items visible that day (done ticks, minutes for timed items), then **Start routine** ("Start routine · item 3 of 5" when partly done, "Resume routine" when in progress), then "Open in Routines".
- **Event:** time, repeat note, overlap note, then **Did you keep it?** Yes / No / Cancelled. This is the schedule-accuracy marking, with the same 7-day window and "tap again to clear" behaviour. See [`schedule-accuracy.md`](schedule-accuracy.md).

## Starting a routine

Start/Resume navigates to `/routines?startGroup=<groupId>`. `RoutinesView`'s URL-param effect (alongside `startNext`, `addHabit`, `resumeTimer`) opens that group's Routine Session at its first visible item that isn't done, using the same rule as `RoutineGroupCard`'s Start Routine button, then clears the param. The timer, Live Activity and session logic are all reused as-is; Schedule never writes routine logs itself.

## Data

- **`app/(app)/schedule/page.tsx`** (server) loads routine groups, active items and the server day's logs. It does no seeding or backfill; Routines still owns that.
- **The client** corrects to the browser's local date and fetches `/api/routine-logs?date=` for other days.
- **Calendar data** comes from `lib/useCalendarDay.ts` (`GET /api/calendar/events`, `PUT /api/calendar/events/mark`). That request also triggers the routine write-back to Google ([`schedule-accuracy.md`](schedule-accuracy.md) Part 4).
- **Block sizes** come from `lib/routine-plan.ts` (`plannedMinutesOn`: active, timed items scheduled that weekday), the same rule the Google write-back uses.
- **Non-Google users** see their routines on the grid with no events.

## Nav and quotes

- **FAB** (`components/BottomNav.tsx`): always goes to `/schedule`, with a calendar icon in place of the jackalope. It gets an `olive-light` ring when you're on Schedule. A running timer is resumed from the pill above the FAB, which is unchanged. The FAB no longer resumes the timer itself.
- **On-demand quote:** moved to tapping the logo in `components/Header.tsx`. The loading-screen quote (`app/(app)/layout.tsx`) is unchanged.

## Known gaps

- Routine blocks show planned times only, not actual times from logs.
- Todos aren't on the grid.
- No drag-to-reschedule.
