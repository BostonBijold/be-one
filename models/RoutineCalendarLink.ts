import { Schema, Document, model, models } from "mongoose";

// One per routine group that has (or had) Google Calendar events written for
// it. Be One owns these events: the app's start time and items are the truth,
// and changes in Google get overwritten. See docs/features/schedule-accuracy.md,
// "Part 4: Routines on Google Calendar".
export interface IRoutineSeries {
  eventId: string;
  rrule: string;       // without UNTIL, e.g. RRULE:FREQ=WEEKLY;BYDAY=MO,TU
  startDate: string;   // YYYY-MM-DD of the first occurrence (user's tz)
}

export interface IRoutineCalendarLink extends Document {
  userId: string;
  groupId: string;
  calendarId: string | null;
  series: IRoutineSeries[];
  timingSignature: string | null;  // calendar, tz, start time, days, durations
  contentSignature: string | null; // title + description
  lockedUntil: Date | null;        // crude mutex against concurrent reconciles
  syncedAt: Date | null;
}

const RoutineCalendarLinkSchema = new Schema<IRoutineCalendarLink>(
  {
    userId: { type: String, required: true },
    groupId: { type: String, required: true },
    calendarId: { type: String, default: null },
    series: {
      type: [{ eventId: String, rrule: String, startDate: String, _id: false }],
      default: [],
    },
    timingSignature: { type: String, default: null },
    contentSignature: { type: String, default: null },
    lockedUntil: { type: Date, default: null },
    syncedAt: { type: Date, default: null },
  },
  { collection: "routinecalendarlinks" }
);

RoutineCalendarLinkSchema.index({ userId: 1, groupId: 1 }, { unique: true });

export default models.RoutineCalendarLink ||
  model<IRoutineCalendarLink>("RoutineCalendarLink", RoutineCalendarLinkSchema);
