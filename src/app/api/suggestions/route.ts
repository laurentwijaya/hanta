import { z } from "zod";
import { actOnSuggestion, suggestAdjacentRoles } from "@/lib/suggest";
import { crossOriginRejection } from "@/lib/requestOrigin";

const ActionSchema = z.object({
  id: z.number().int().positive(),
  status: z.enum(["accepted", "dismissed"]),
});

export async function POST(request: Request): Promise<Response> {
  const rejected = crossOriginRejection(request);
  if (rejected) return rejected;
  try {
    return Response.json({ suggestions: await suggestAdjacentRoles() });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not generate suggestions.";
    const status = message === "Create a profile before generating role suggestions." ? 400 : 502;
    return Response.json({ error: message }, { status });
  }
}

export async function PATCH(request: Request): Promise<Response> {
  const rejected = crossOriginRejection(request);
  if (rejected) return rejected;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsed = ActionSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? "Invalid suggestion action." }, { status: 400 });
  }
  try {
    return Response.json({ suggestion: actOnSuggestion(parsed.data.id, parsed.data.status) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not update suggestion.";
    return Response.json({ error: message }, { status: message === "Suggestion not found." ? 404 : 409 });
  }
}
