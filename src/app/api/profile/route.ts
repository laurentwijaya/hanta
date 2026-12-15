import { ZodError } from "zod";
import { getProfile, saveProfile } from "@/lib/profile";
import { ProfileSchema } from "@/lib/profileSchema";
import { crossOriginRejection } from "@/lib/requestOrigin";

export async function GET(): Promise<Response> {
  return Response.json({ profile: getProfile() });
}

export async function PUT(request: Request): Promise<Response> {
  const rejected = crossOriginRejection(request);
  if (rejected) return rejected;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  try {
    const profile = ProfileSchema.parse(body);
    saveProfile(profile);
    return Response.json({ profile: getProfile() });
  } catch (error) {
    if (error instanceof ZodError) {
      return Response.json({ error: error.issues[0]?.message ?? "Invalid profile." }, { status: 400 });
    }
    throw error;
  }
}
