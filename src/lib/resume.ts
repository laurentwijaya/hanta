import { z } from "zod";
import { getAnalysis } from "@/lib/analyze";
import { getJob } from "@/lib/jobsQuery";
import { getProfile, type Profile } from "@/lib/profile";
import { callLLM } from "@/lib/llm";

const GeneratedResumeSchema = z.object({
  summary: z.object({ text: z.string(), sourceIds: z.array(z.string()) }),
  skills: z.array(z.string()),
  experience: z.array(z.object({ bullets: z.array(z.object({ text: z.string().trim().min(1), sourceId: z.string() })) })),
  projects: z.array(z.object({ bullets: z.array(z.object({ text: z.string().trim().min(1), sourceId: z.string() })) })),
});

type GeneratedResume = z.infer<typeof GeneratedResumeSchema>;
type ResumeBullet = { text: string; sourceId: string };

export type ResumeDoc = {
  summary: { text: string; sourceIds: string[] };
  skills: string[];
  experience: Array<{ role: string; company: string; dates: string; bullets: ResumeBullet[] }>;
  projects: Array<{ name: string; bullets: ResumeBullet[] }>;
  education: Profile["education"];
};

export type ResumePageFit = { pages: number; lastPageFill: number; overTwoPages: boolean; thinLastPage: boolean; charCount: number };

export function estimatePageFit(doc: ResumeDoc): ResumePageFit {
  const content = [
    doc.summary.text,
    ...doc.skills,
    ...doc.experience.flatMap((item) => [item.role, item.company, item.dates, ...item.bullets.map((bullet) => bullet.text)]),
    ...doc.projects.flatMap((item) => [item.name, ...item.bullets.map((bullet) => bullet.text)]),
    ...doc.education.flatMap((item) => [item.school, item.credential, item.year]),
  ].join("\n");
  const charCount = content.length;
  const pages = Math.max(1, Math.ceil(charCount / 3200));
  const remainder = charCount % 3200;
  const lastPageFill = charCount === 0 ? 0 : (remainder === 0 ? 3200 : remainder) / 3200;
  return {
    pages,
    lastPageFill: Math.round(lastPageFill * 100) / 100,
    overTwoPages: pages > 2,
    thinLastPage: pages === 2 && lastPageFill < 0.55,
    charCount,
  };
}

function evidenceFor(profile: Profile) {
  return [
    ...profile.experiences.flatMap((experience) => experience.bullets.map((bullet) => ({
      sourceId: bullet.id, type: "experience" as const, context: `${experience.role} at ${experience.company}`, text: bullet.text,
    }))),
    ...profile.projects.flatMap((project) => project.bullets.map((bullet) => ({
      sourceId: bullet.id, type: "project" as const, context: project.name, text: bullet.text,
    }))),
  ];
}

function dates(start: string, end: string | null): string {
  if (!start) return end ?? "";
  return `${start} – ${end ?? "Present"}`;
}

function buildDoc(generated: GeneratedResume, profile: Profile): ResumeDoc {
  const evidence = evidenceFor(profile);
  const evidenceById = new Map(evidence.map((item) => [item.sourceId, item]));
  const used = new Set<string>();
  const experienceBullets = new Map<string, ResumeBullet[]>();
  const projectBullets = new Map<string, ResumeBullet[]>();

  for (const group of generated.experience) {
    for (const bullet of group.bullets) {
      const source = evidenceById.get(bullet.sourceId);
      if (!source || source.type !== "experience" || used.has(bullet.sourceId)) continue;
      const parent = profile.experiences.find((item) => item.bullets.some((evidenceBullet) => evidenceBullet.id === bullet.sourceId));
      if (!parent) continue;
      const items = experienceBullets.get(parent.id) ?? [];
      items.push(bullet);
      experienceBullets.set(parent.id, items);
      used.add(bullet.sourceId);
    }
  }

  for (const group of generated.projects) {
    for (const bullet of group.bullets) {
      const source = evidenceById.get(bullet.sourceId);
      if (!source || source.type !== "project" || used.has(bullet.sourceId)) continue;
      const parent = profile.projects.find((item) => item.bullets.some((evidenceBullet) => evidenceBullet.id === bullet.sourceId));
      if (!parent) continue;
      const items = projectBullets.get(parent.id) ?? [];
      items.push(bullet);
      projectBullets.set(parent.id, items);
      used.add(bullet.sourceId);
    }
  }

  const validSourceIds = new Set(evidence.map((item) => item.sourceId));
  const summaryText = generated.summary.text.trim();
  const isPlaceholderSummary = /^(?:\.{2,}|…+)$/u.test(summaryText);
  const sourceIds = isPlaceholderSummary
    ? []
    : [...new Set(generated.summary.sourceIds.filter((sourceId) => validSourceIds.has(sourceId)))];
  const profileSkills = new Map(profile.skills.map((skill) => [skill.toLowerCase(), skill]));
  const skills = [...new Set(generated.skills.map((skill) => profileSkills.get(skill.trim().toLowerCase())).filter((skill): skill is string => Boolean(skill)))];

  return {
    summary: { text: sourceIds.length > 0 ? generated.summary.text : "", sourceIds },
    skills,
    experience: profile.experiences.flatMap((experience) => {
      const bullets = experienceBullets.get(experience.id);
      return bullets?.length ? [{ role: experience.role, company: experience.company, dates: dates(experience.start, experience.end), bullets }] : [];
    }),
    projects: profile.projects.flatMap((project) => {
      const bullets = projectBullets.get(project.id);
      return bullets?.length ? [{ name: project.name, bullets }] : [];
    }),
    education: profile.education,
  };
}

function bulletCount(groups: Array<{ bullets: ResumeBullet[] }>): number {
  return groups.reduce((count, group) => count + group.bullets.length, 0);
}

export async function buildResume(uuid: string): Promise<ResumeDoc> {
  const job = getJob(uuid);
  if (!job) throw new Error("Job not found.");
  const profile = getProfile();
  if (!profile) throw new Error("Create a profile before building a resume.");
  const analysis = getAnalysis(uuid);
  if (!analysis) throw new Error("Analyze the job before building a tailored resume.");

  const system = [
    "Create a concise, ATS-friendly resume draft tailored to the target role.",
    "Use only supplied profile evidence bullets. Copy every sourceId exactly from the supplied evidence.",
    "Every summary claim and generated experience/project bullet must reference its sourceId. Do not invent evidence.",
    "Include the strongest relevant experience and project bullets; do not return empty experience or projects when matching evidence is supplied.",
    "Return only profile skills exactly as supplied. Do not invent dates, employers, credentials, metrics, or skills.",
    "Do not use placeholders or ellipses. Any non-empty summary must be real prose supported by supplied sourceIds; otherwise use empty text and an empty sourceIds array.",
    "Return exactly the fields required by the supplied JSON Schema, with no explanatory prose.",
  ].join(" ");
  const evidence = evidenceFor(profile);
  const baseUser = JSON.stringify({
    targetJob: { title: job.title, requirements: analysis.requirements.map(({ text, category }) => ({ text, category })) },
    profileSkills: profile.skills,
    evidence,
  });
  let retryGuidance = "";

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const user = attempt === 0
      ? baseUser
      : `${baseUser}\n\n${retryGuidance}`;
    const generated = await callLLM({ system, user, schema: GeneratedResumeSchema, maxTokens: 4096 });
    const resume = buildDoc(generated, profile);
    const counts = {
      generatedExperienceBullets: bulletCount(generated.experience),
      retainedExperienceBullets: bulletCount(resume.experience),
      generatedProjectBullets: bulletCount(generated.projects),
      retainedProjectBullets: bulletCount(resume.projects),
      generatedSummarySources: generated.summary.sourceIds.length,
      retainedSummarySources: resume.summary.sourceIds.length,
      profileEvidenceBullets: evidence.length,
    };
    const bulletEvidenceDropped = counts.generatedExperienceBullets > counts.retainedExperienceBullets
      || counts.generatedProjectBullets > counts.retainedProjectBullets;
    const summarySourcesDropped = counts.generatedSummarySources > counts.retainedSummarySources;
    const hasSummary = Boolean(resume.summary.text.trim() && resume.summary.sourceIds.length > 0);
    const noEvidenceBackedContent = evidence.length > 0
      && counts.retainedExperienceBullets === 0
      && counts.retainedProjectBullets === 0
      && !hasSummary;
    const evidenceIssue = bulletEvidenceDropped || summarySourcesDropped || noEvidenceBackedContent;
    const retryForEvidence = bulletEvidenceDropped || noEvidenceBackedContent;
    if (evidenceIssue) console.warn("Resume evidence selection:", counts);

    if (attempt === 1 && noEvidenceBackedContent) {
      throw new Error("The model could not produce an evidence-backed resume. Review the profile evidence and retry.");
    }

    const pageFit = estimatePageFit(resume);
    if (attempt === 0 && (pageFit.overTwoPages || retryForEvidence)) {
      retryGuidance = [
        pageFit.overTwoPages && "The previous draft exceeded two pages. Keep the strongest relevant evidence and fit within two pages.",
        retryForEvidence && "The previous draft lost evidence while validating sourceIds. Copy every sourceId exactly from the supplied evidence and include relevant experience/project bullets.",
      ].filter(Boolean).join(" ");
      continue;
    }
    return resume;
  }

  throw new Error("Could not build a resume.");
}
