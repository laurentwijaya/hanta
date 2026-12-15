import { z } from "zod";
import { setStage } from "@/lib/applications";
import { crossOriginRejection } from "@/lib/requestOrigin";

const StageRequestSchema = z.object({
  stage: z.enum(["applied", "screening", "interview", "offer", "rejected", "withdrawn"]),
  appliedAt: z.string().optional(),
  notes: z.string().max(5000).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ uuid: string }> },
): Promise<Response> {
  const rejected = crossOriginRejection(request);
  if (rejected) return rejected;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = StageRequestSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? "Invalid application stage." }, { status: 400 });
  }

  const { uuid } = await context.params;
  try {
    return Response.json({ application: setStage(uuid, parsed.data.stage, parsed.data) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not update application stage.";
    return Response.json({ error: message }, { status: message === "Job not found." ? 404 : 400 });
  }
}
