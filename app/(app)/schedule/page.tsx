import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { connectDB } from "@/lib/mongoose";
import RoutineGroup from "@/models/RoutineGroup";
import RoutineItem from "@/models/RoutineItem";
import RoutineLog from "@/models/RoutineLog";
import ScheduleView, { type ScheduleGroup, type ScheduleLog } from "@/components/ScheduleView";

export const dynamic = "force-dynamic";

const DEV_USER_ID = "dev-local-user";

// The Schedule home (center nav button): routines and Google Calendar events
// on one hour grid. Loads routine groups + items + the server-day's logs; the
// client corrects to the browser's local date and fetches calendar events
// itself. See docs/features/schedule.md.
export default async function SchedulePage() {
  const skipAuth = process.env.SKIP_AUTH === "true";
  const session = await auth();
  if (!skipAuth && !session?.user?.id) redirect("/login");
  const userId = session?.user?.id ?? (skipAuth ? DEV_USER_ID : null);
  if (!userId) redirect("/login");

  await connectDB();
  const today = new Date().toISOString().split("T")[0];

  const groups = await RoutineGroup.find({ userId }).sort({ order: 1 }).lean();
  const items = await RoutineItem.find({ userId, isActive: true, groupId: { $in: groups.map((g) => g._id) } })
    .sort({ order: 1 })
    .lean();

  const scheduleGroups: ScheduleGroup[] = groups.map((g) => ({
    _id: g._id.toString(),
    name: g.name,
    timeOfDay: g.timeOfDay as ScheduleGroup["timeOfDay"],
    startTime: g.startTime ?? null,
    items: items
      .filter((i) => i.groupId.toString() === g._id.toString())
      .map((i) => ({
        _id: i._id.toString(),
        name: i.name,
        projectedMinutes: i.projectedMinutes,
        order: i.order,
        itemType: i.itemType,
        scheduledDays: i.scheduledDays ?? [0, 1, 2, 3, 4, 5, 6],
      })),
  }));

  const logs = await RoutineLog.find({ userId, date: today }).select("routineItemId state").lean();
  const initialLogs: ScheduleLog[] = logs.map((l) => ({
    routineItemId: l.routineItemId.toString(),
    state: l.state as string,
  }));

  return (
    <ScheduleView
      groups={scheduleGroups}
      initialLogs={initialLogs}
      serverToday={today}
      userName={session?.user?.name ?? "Developer"}
      skipAuth={skipAuth}
    />
  );
}
