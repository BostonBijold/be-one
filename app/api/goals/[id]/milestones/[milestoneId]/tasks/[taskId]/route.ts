import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { connectDB } from "@/lib/mongoose";
import GoalModel, { serializeGoal, deriveMilestoneComplete } from "@/models/Goal";

export const dynamic = "force-dynamic";

const DEV_USER_ID = "dev-local-user";
function resolveUserId(id?: string) {
  return id ?? (process.env.SKIP_AUTH === "true" ? DEV_USER_ID : null);
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string; milestoneId: string; taskId: string } }
) {
  const session = await auth();
  const userId = resolveUserId(session?.user?.id);
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json() as {
    done?: boolean;
    name?: string;
    scheduledDate?: string | null;
    scheduledTime?: string | null;
    estimatedMinutes?: number | null;
    note?: string | null;
    milestoneId?: string; // move the task to another milestone of the same goal
  };

  await connectDB();
  const goal = await GoalModel.findOne({ _id: params.id, userId });
  if (!goal) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const milestone = goal.milestones.id(params.milestoneId);
  if (!milestone) return NextResponse.json({ error: "Milestone not found" }, { status: 404 });

  const task = milestone.tasks.id(params.taskId);
  if (!task) return NextResponse.json({ error: "Task not found" }, { status: 404 });

  if (body.done !== undefined) {
    task.done = body.done;
    task.completedAt = body.done ? new Date() : null;
  }
  if (body.name !== undefined) task.name = body.name.trim();
  if (body.scheduledDate !== undefined) task.scheduledDate = body.scheduledDate;
  if (body.scheduledTime !== undefined) task.scheduledTime = body.scheduledTime;
  if (body.estimatedMinutes !== undefined) task.estimatedMinutes = body.estimatedMinutes;
  if (body.note !== undefined) task.note = body.note;

  if (body.milestoneId && body.milestoneId !== params.milestoneId) {
    const target = goal.milestones.id(body.milestoneId);
    if (!target) return NextResponse.json({ error: "Target milestone not found" }, { status: 404 });
    const moved = task.toObject();
    milestone.tasks.pull({ _id: params.taskId });
    target.tasks.push(moved);
    deriveMilestoneComplete(target);
  }

  deriveMilestoneComplete(milestone);
  await goal.save();

  const lean = await GoalModel.findById(goal._id).lean();
  return NextResponse.json(serializeGoal(lean!));
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: { id: string; milestoneId: string; taskId: string } }
) {
  const session = await auth();
  const userId = resolveUserId(session?.user?.id);
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectDB();
  const goal = await GoalModel.findOne({ _id: params.id, userId });
  if (!goal) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const milestone = goal.milestones.id(params.milestoneId);
  if (!milestone) return NextResponse.json({ error: "Milestone not found" }, { status: 404 });

  milestone.tasks.pull({ _id: params.taskId });
  deriveMilestoneComplete(milestone);
  await goal.save();

  const lean = await GoalModel.findById(goal._id).lean();
  return NextResponse.json(serializeGoal(lean!));
}
