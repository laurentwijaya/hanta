import { analyzeJob } from "@/lib/analyze";
import { ProfileConflictError } from "@/lib/profile";
import { crossOriginRejection } from "@/lib/requestOrigin";

export async function POST(
  request: Request,
  context: { params: Promise<{ uuid: string }> },
): Promise<Response> {
  const rejected = crossOriginRejection(request);
  if (rejected) return rejected;
  const { uuid } = await context.params;
  try {
    return Response.json(await analyzeJob(uuid));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Job analysis failed.";
    const status = error instanceof ProfileConflictError ? 409 : message === "Job not found." ? 404 : message === "Create a profile before analyzing jobs." ? 400 : 502;
    return Response.json({ error: message }, { status });
  }
}
