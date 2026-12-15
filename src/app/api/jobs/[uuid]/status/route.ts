import { z } from "zod";
import { setJobStatus } from "@/lib/jobsQuery";
import { crossOriginRejection } from "@/lib/requestOrigin";

const JobStatusSchema = z.object({ status: z.enum(["saved", "dismissed"]) });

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

  const parsed = JobStatusSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? "Invalid job status." }, { status: 400 });
  }

  const { uuid } = await context.params;
  try {
    setJobStatus(uuid, parsed.data.status);
    return Response.json({ uuid, status: parsed.data.status });
  } catch (error) {
    if (error instanceof Error && error.message === "Job not found.") {
      return Response.json({ error: error.message }, { status: 404 });
    }
    throw error;
  }
}
