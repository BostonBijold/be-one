import { disconnectCalendar } from "@/lib/google/connection";
import { endAllRoutineEvents } from "@/lib/calendar/routine-sync";

// Full disconnect: end routine series while the token still works (past
// occurrences stay in Google as history), then revoke and clear everything.
// Kept out of lib/google/connection.ts so /work, which imports that file,
// never pulls in routine models.
export async function disconnectCalendarFully(userId: string): Promise<void> {
  await endAllRoutineEvents(userId);
  await disconnectCalendar(userId);
}
