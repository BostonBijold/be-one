import { Schema, Document, model, models } from "mongoose";

// Per-user Google Calendar settings. The OAuth tokens themselves are NOT here —
// they live on the Auth.js `accounts` document (provider "google"), written by
// lib/auth.ts's events.signIn. See docs/features/schedule-accuracy.md.
export interface ICalendarConnection extends Document {
  userId: string;
  googleEmail: string;
  readCalendarIds: string[];     // calendars schedule accuracy reads
  workCalendarId: string | null; // where /work writes sessions; null = off
  needsReconnect: boolean;       // set when a token refresh gets invalid_grant
  lastSyncedAt: Date | null;     // event-sync throttle (Phase 2)
  connectedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const CalendarConnectionSchema = new Schema<ICalendarConnection>(
  {
    userId: { type: String, required: true, unique: true },
    googleEmail: { type: String, required: true },
    readCalendarIds: { type: [String], default: [] },
    workCalendarId: { type: String, default: null },
    needsReconnect: { type: Boolean, default: false },
    lastSyncedAt: { type: Date, default: null },
    connectedAt: { type: Date, required: true },
  },
  { timestamps: true, collection: "calendarconnections" }
);

export default models.CalendarConnection ||
  model<ICalendarConnection>("CalendarConnection", CalendarConnectionSchema);
