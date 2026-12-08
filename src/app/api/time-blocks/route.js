import { connectToDB } from "@/lib/db";
import TimeBlock from "@/models/TimeBlock";
import { z } from "zod";
import { timeBlockSchema, timeBlockUpdateSchema, timeBlockIdSchema } from "@/lib/timeBlockSchema.mjs";
import { validateIdentityHeaders, validateJsonBody, jsonError } from "@/utils/apiValidation";

function ownerQuery({ userId, sessionId }) {
  return userId ? { user: userId } : { sessionId };
}

export async function GET(req) {
  try {
    const identity = await validateIdentityHeaders(req, { feature: "planner" });
    if (!identity.ok) return identity.response;
    await connectToDB();
    return Response.json(await TimeBlock.find(ownerQuery(identity.data)).sort({ startDate: 1, startMinute: 1 }));
  } catch (error) {
    console.error("Error loading time blocks:", error);
    return jsonError(500, "Could not load time blocks");
  }
}

async function write(req, method) {
  try {
    const identity = await validateIdentityHeaders(req, { feature: "planner" });
    if (!identity.ok) return identity.response;
    const schema = method === "POST" ? timeBlockSchema : method === "PATCH" ? timeBlockUpdateSchema : z.object({ id: timeBlockIdSchema });
    const body = await validateJsonBody(req, schema);
    if (!body.ok) return body.response;
    await connectToDB();
    const owner = ownerQuery(identity.data);
    if (method === "POST") {
      const block = await TimeBlock.create({ ...body.data, ...owner, isTemporary: !identity.data.userId });
      return Response.json(block, { status: 201 });
    }
    const { id, ...updates } = body.data;
    const filter = { _id: id, ...owner };
    const block = method === "PATCH"
      ? await TimeBlock.findOneAndUpdate(filter, { $set: updates }, { new: true, runValidators: true })
      : await TimeBlock.findOneAndDelete(filter);
    if (!block) return jsonError(404, "Time block not found");
    return Response.json(method === "DELETE" ? { success: true } : block);
  } catch (error) {
    console.error("Error saving time block:", error);
    return jsonError(500, "Could not save time block");
  }
}
export const POST = (req) => write(req, "POST");
export const PATCH = (req) => write(req, "PATCH");
export const DELETE = (req) => write(req, "DELETE");
