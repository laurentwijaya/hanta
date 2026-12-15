import { buildResume, estimatePageFit } from "@/lib/resume";
import { crossOriginRejection } from "@/lib/requestOrigin";

export async function POST(
  request: Request,
  context: { params: Promise<{ uuid: string }> },
): Promise<Response> {
  const rejected = crossOriginRejection(request);
  if (rejected) return rejected;
  const { uuid } = await context.params;
  try {
    const resume = await buildResume(uuid);
    return Response.json({ resume, pageFit: estimatePageFit(resume) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not build the tailored resume.";
    const status = message === "Job not found." ? 404 : message.startsWith("Create a profile") || message.startsWith("Analyze the job") ? 400 : 502;
    return Response.json({ error: message }, { status });
  }
}
