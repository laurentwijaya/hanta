import { z } from "zod";
import { getPullKeywords, runPull } from "@/lib/pull";
import { crossOriginRejection } from "@/lib/requestOrigin";

const PullRequestSchema = z.object({
  keywords: z.array(z.string().trim().min(1)).min(1).max(3),
});

export async function GET(): Promise<Response> {
  return Response.json({ keywords: getPullKeywords() });
}

export async function POST(request: Request): Promise<Response> {
  const rejected = crossOriginRejection(request);
  if (rejected) return rejected;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsed = PullRequestSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? "Select up to three pull keywords." }, { status: 400 });
  }

  const configured = new Set(getPullKeywords());
  if (parsed.data.keywords.some((keyword) => !configured.has(keyword))) {
    return Response.json({ error: "Select only configured pull keywords." }, { status: 400 });
  }

  return Response.json(await runPull(parsed.data.keywords));
}
