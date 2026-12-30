import { Schema, Document, model, models } from "mongoose";

// Cache of Google Calendar occurrences that FOLLOWS Google: re-synced, moved,
// and dropped as Google changes. History lives in EventMark, never here.
// See docs/features/schedule-accuracy.md, "CalendarEvent model".
export type CalendarEventStatus = "confirmed" | "tentative" | "cancelled";

export interface ICalendarEvent extends Document {
  userId: string;
  calendarId: string;
  googleEventId: string;          // instance id (unique per occurrence with singleEvents=true)
  recurringEventId: string | null;
  isRepeatable: boolean;
  title: string;
  start: Date;
  end: Date;
  date: string;                   // YYYY-MM-DD of start, in the user's tz at last sync
  status: CalendarEventStatus;
  eventType: string;
  syncedAt: Date;
}

const CalendarEventSchema = new Schema<ICalendarEvent>(
  {
    userId: { type: String, required: true },
    calendarId: { type: String, required: true },
    googleEventId: { type: String, required: true },
    recurringEventId: { type: String, default: null },
    isRepeatable: { type: Boolean, required: true },
    title: { type: String, required: true },
    start: { type: Date, required: true },
    end: { type: Date, required: true },
    date: { type: String, required: true },
    status: { type: String, enum: ["confirmed", "tentative", "cancelled"], required: true },
    eventType: { type: String, default: "default" },
    syncedAt: { type: Date, required: true },
  },
  { collection: "calendarevents" }
);

CalendarEventSchema.index({ userId: 1, calendarId: 1, googleEventId: 1 }, { unique: true });
CalendarEventSchema.index({ userId: 1, date: 1 });

export default models.CalendarEvent || model<ICalendarEvent>("CalendarEvent", CalendarEventSchema);
