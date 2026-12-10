import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { connectDB } from "@/lib/mongoose";
import GoalModel, { serializeGoal } from "@/models/Goal";

export const dynamic = "force-dynamic";

const DEV_USER_ID = "dev-local-user";
function resolveUserId(id?: string) {
  return id ?? (process.env.SKIP_AUTH === "true" ? DEV_USER_ID : null);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// POST — log an outcome check-in { value, date: YYYY-MM-DD, note? }.
// Entries are kept sorted by date so outcomeLog[last] is always the latest reading.
export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await auth();
  const userId = resolveUserId(session?.user?.id);
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json() as { value?: number; date?: string; note?: string | null };
  const value = Number(body.value);
  if (body.value === undefined || body.value === null || !Number.isFinite(value)) {
    return NextResponse.json({ error: "Numeric value required" }, { status: 400 });
  }
  if (!body.date || !DATE_RE.test(body.date)) {
    return NextResponse.json({ error: "date must be YYYY-MM-DD" }, { status: 400 });
  }

  await connectDB();
  const goal = await GoalModel.findOne({ _id: params.id, userId });
  if (!goal) return NextResponse.json({ error: "Not found" }, { status: 404 });

  goal.outcomeLog.push({ value, date: body.date, note: body.note?.trim() || null } as never);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sorted = goal.outcomeLog.map((e: any) => e.toObject()).sort(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (a: any, b: any) => a.date.localeCompare(b.date)
  );
  goal.set("outcomeLog", sorted);
  await goal.save();

  const lean = await GoalModel.findById(goal._id).lean();
  return NextResponse.json(serializeGoal(lean!), { status: 201 });
}

// DELETE ?entryId=… — remove a mistaken check-in.
export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await auth();
  const userId = resolveUserId(session?.user?.id);
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const entryId = req.nextUrl.searchParams.get("entryId");
  if (!entryId) return NextResponse.json({ error: "entryId required" }, { status: 400 });

  await connectDB();
  const goal = await GoalModel.findOne({ _id: params.id, userId });
  if (!goal) return NextResponse.json({ error: "Not found" }, { status: 404 });

  goal.outcomeLog.pull({ _id: entryId });
  await goal.save();

  const lean = await GoalModel.findById(goal._id).lean();
  return NextResponse.json(serializeGoal(lean!));
}
