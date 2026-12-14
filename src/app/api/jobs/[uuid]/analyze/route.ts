import { analyzeJob } from "@/lib/analyze";

export async function POST(
  _request: Request,
  context: { params: Promise<{ uuid: string }> },
): Promise<Response> {
  const { uuid } = await context.params;
  try {
    return Response.json(await analyzeJob(uuid));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Job analysis failed.";
    const status = message === "Job not found." ? 404 : message === "Create a profile before analyzing jobs." ? 400 : 502;
    return Response.json({ error: message }, { status });
  }
}
