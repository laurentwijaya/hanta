import { z } from "zod";

const EvidenceBulletSchema = z.object({
  id: z.string().trim().min(1),
  text: z.string().trim().min(1),
});

export const ProfileSchema = z
  .object({
    name: z.string().trim().min(1),
    email: z.string(),
    phone: z.string(),
    links: z.array(z.string()),
    summary: z.string(),
    skills: z.array(z.string().trim().min(1)),
    experiences: z.array(
      z.object({
        id: z.string().trim().min(1),
        role: z.string(),
        company: z.string(),
        start: z.string(),
        end: z.string().nullable(),
        bullets: z.array(EvidenceBulletSchema),
      }),
    ),
    projects: z.array(
      z.object({
        id: z.string().trim().min(1),
        name: z.string(),
        bullets: z.array(EvidenceBulletSchema),
      }),
    ),
    education: z.array(
      z.object({
        id: z.string().trim().min(1),
        school: z.string(),
        credential: z.string(),
        year: z.string(),
      }),
    ),
    preferences: z.object({
      targetTitles: z.array(z.string()),
      employmentTypes: z.array(z.string()),
      minSalary: z.number().nullable(),
    }),
  })
  .superRefine((profile, context) => {
    const ids = new Set<string>();
    for (const bullet of [...profile.experiences, ...profile.projects].flatMap((item) => item.bullets)) {
      if (ids.has(bullet.id)) {
        context.addIssue({ code: "custom", message: `Duplicate evidence id: ${bullet.id}`, path: ["bullets"] });
      }
      ids.add(bullet.id);
    }
  });

export type Profile = z.infer<typeof ProfileSchema>;
