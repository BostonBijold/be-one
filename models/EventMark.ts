import { Schema, Document, model, models } from "mongoose";

// Frozen history: one mark per calendar occurrence, with the title and
// scheduled time snapshotted at mark time, so later edits in Google never
// rewrite history. Survives re-sync, removal from Google, and disconnect.
// See docs/features/schedule-accuracy.md, "EventMark model".
export type EventMarkValue = "yes" | "no" | "cancelled";

export interface IEventMark extends Document {
  userId: string;
  calendarId: string;
  googleEventId: string;
  recurringEventId: string | null;
  isRepeatable: boolean;
  title: string;
  scheduledStart: Date;
  scheduledEnd: Date;
  date: string;          // YYYY-MM-DD — drives which week it scores in
  mark: EventMarkValue;
  markedAt: Date;
}

const EventMarkSchema = new Schema<IEventMark>(
  {
    userId: { type: String, required: true },
    calendarId: { type: String, required: true },
    googleEventId: { type: String, required: true },
    recurringEventId: { type: String, default: null },
    isRepeatable: { type: Boolean, required: true },
    title: { type: String, required: true },
    scheduledStart: { type: Date, required: true },
    scheduledEnd: { type: Date, required: true },
    date: { type: String, required: true },
    mark: { type: String, enum: ["yes", "no", "cancelled"], required: true },
    markedAt: { type: Date, required: true },
  },
  { collection: "eventmarks" }
);

EventMarkSchema.index({ userId: 1, calendarId: 1, googleEventId: 1 }, { unique: true });
EventMarkSchema.index({ userId: 1, date: 1 });

export default models.EventMark || model<IEventMark>("EventMark", EventMarkSchema);
