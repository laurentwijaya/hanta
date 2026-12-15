import { getDB } from "@/lib/db";
import { recomputePrescores } from "@/lib/jobsQuery";
import { ProfileSchema, type Profile } from "@/lib/profileSchema";

export { ProfileSchema, type Profile } from "@/lib/profileSchema";

export class ProfileConflictError extends Error {
  constructor(message = "Profile changed in another tab. Reload it before saving again.") {
    super(message);
    this.name = "ProfileConflictError";
  }
}

export function getProfile(): Profile | null {
  const row = getDB().prepare("SELECT json FROM profile WHERE id = 1").get() as { json: string } | undefined;
  return row ? ProfileSchema.parse(JSON.parse(row.json)) : null;
}

export function getProfileRevision(): number {
  const row = getDB().prepare("SELECT revision FROM profile WHERE id = 1").get() as { revision: number } | undefined;
  return row?.revision ?? 0;
}

export function saveProfile(profile: Profile, options: { expectedRevision?: number } = {}): number {
  const validated = ProfileSchema.parse(profile);
  const parsed = {
    ...validated,
    skills: [...new Set(validated.skills.map((skill) => skill.trim().toLowerCase()).filter(Boolean))],
  };
  const db = getDB();
  return db.transaction(() => {
    const currentRevision = getProfileRevision();
    if (options.expectedRevision !== undefined && options.expectedRevision !== currentRevision) {
      throw new ProfileConflictError();
    }
    const existing = getProfile();
    const profileChanged = existing
      ? JSON.stringify({ skills: existing.skills, experiences: existing.experiences, projects: existing.projects }) !==
        JSON.stringify({ skills: parsed.skills, experiences: parsed.experiences, projects: parsed.projects })
      : Boolean(db.prepare("SELECT 1 FROM analyses LIMIT 1").get());
    const revision = currentRevision + 1;
    db.prepare(`
      INSERT INTO profile (id, json, revision) VALUES (1, ?, ?)
      ON CONFLICT(id) DO UPDATE SET json = excluded.json, revision = excluded.revision
    `).run(JSON.stringify(parsed), revision);
    if (profileChanged) db.prepare("DELETE FROM analyses").run();
    recomputePrescores(parsed);
    return revision;
  })();
}

const entities: Record<string, string> = {
  amp: "&",
  apos: "'",
  bull: "•",
  gt: ">",
  hellip: "…",
  ldquo: "“",
  lsquo: "‘",
  lt: "<",
  mdash: "—",
  nbsp: " ",
  ndash: "–",
  quot: '"',
  rdquo: "”",
  rsquo: "’",
};

function decodeEntity(entity: string): string {
  if (entity.startsWith("#")) {
    const hex = entity[1]?.toLowerCase() === "x";
    const value = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
    if (Number.isInteger(value) && value >= 0 && value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff)) {
      return String.fromCodePoint(value);
    }
  }
  return entities[entity.toLowerCase()] ?? `&${entity};`;
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x?[\da-f]+|[a-z][\da-z]+);/gi, (_, entity: string) => decodeEntity(entity))
    .replace(/\s+/g, " ")
    .trim();
}
