import { ZodError } from "zod";
import { getProfile, getProfileRevision, ProfileConflictError, saveProfile } from "@/lib/profile";
import { ProfileSchema } from "@/lib/profileSchema";
import { crossOriginRejection } from "@/lib/requestOrigin";

function profileEtag(revision: number): string {
  return `"${revision}"`;
}

function parseIfMatch(value: string | null): number | undefined | null {
  if (value === null) return undefined;
  const match = /^"(\d+)"$/.exec(value);
  return match ? Number(match[1]) : null;
}

export async function GET(): Promise<Response> {
  return Response.json(
    { profile: getProfile() },
    { headers: { ETag: profileEtag(getProfileRevision()), "Cache-Control": "no-store" } },
  );
}

export async function PUT(request: Request): Promise<Response> {
  const rejected = crossOriginRejection(request);
  if (rejected) return rejected;
  const expectedRevision = parseIfMatch(request.headers.get("if-match"));
  if (expectedRevision === null) {
    return Response.json({ error: "If-Match must be a valid profile revision." }, { status: 400 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  try {
    const profile = ProfileSchema.parse(body);
    const revision = saveProfile(profile, { expectedRevision });
    return Response.json(
      { profile: getProfile() },
      { headers: { ETag: profileEtag(revision), "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof ZodError) {
      return Response.json({ error: error.issues[0]?.message ?? "Invalid profile." }, { status: 400 });
    }
    if (error instanceof ProfileConflictError) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    throw error;
  }
}
