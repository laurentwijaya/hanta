"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { Profile } from "@/lib/profileSchema";

const emptyProfile: Profile = {
  name: "",
  email: "",
  phone: "",
  links: [],
  summary: "",
  skills: [],
  experiences: [],
  projects: [],
  education: [],
  preferences: { targetTitles: [], employmentTypes: [], minSalary: null },
};

function parseList(value: string): string[] {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function newId(): string {
  return crypto.randomUUID();
}

export default function ProfilePage() {
  const [profile, setProfile] = useState<Profile>(emptyProfile);
  const [linksText, setLinksText] = useState("");
  const [skillsText, setSkillsText] = useState("");
  const [targetTitlesText, setTargetTitlesText] = useState("");
  const [employmentTypesText, setEmploymentTypesText] = useState("");
  const [loading, setLoading] = useState(true);
  const [isNewProfile, setIsNewProfile] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [etag, setEtag] = useState("");
  const [saveError, setSaveError] = useState("");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);

  async function loadProfile() {
    setLoading(true);
    setLoadError("");
    try {
      const response = await fetch("/api/profile");
      if (!response.ok) throw new Error("Could not load your profile. Try again.");
      setEtag(response.headers.get("etag") ?? "");
      const result = (await response.json()) as { profile: Profile | null };
      const loadedProfile = result.profile ?? emptyProfile;
      setIsNewProfile(!result.profile);
      setProfile(loadedProfile);
      setLinksText(loadedProfile.links.join(", "));
      setSkillsText(loadedProfile.skills.join(", "));
      setTargetTitlesText(loadedProfile.preferences.targetTitles.join(", "));
      setEmploymentTypesText(loadedProfile.preferences.employmentTypes.join(", "));
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Could not load your profile.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadProfile();
  }, []);

  function updateField<K extends keyof Profile>(field: K, value: Profile[K]) {
    setProfile((current) => ({ ...current, [field]: value }));
  }

  function updateExperience(index: number, patch: Partial<Profile["experiences"][number]>) {
    updateField("experiences", profile.experiences.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  function updateProject(index: number, patch: Partial<Profile["projects"][number]>) {
    updateField("projects", profile.projects.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  function updateEducation(index: number, patch: Partial<Profile["education"][number]>) {
    updateField("education", profile.education.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setSaveError("");
    setStatus("");
    const payload: Profile = {
      ...profile,
      links: parseList(linksText),
      skills: parseList(skillsText),
      preferences: {
        ...profile.preferences,
        targetTitles: parseList(targetTitlesText),
        employmentTypes: parseList(employmentTypesText),
      },
    };

    try {
      const response = await fetch("/api/profile", {
        method: "PUT",
        headers: { "content-type": "application/json", ...(etag ? { "if-match": etag } : {}) },
        body: JSON.stringify(payload),
      });
      const result = (await response.json()) as { profile?: Profile; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not save your profile.");
      setEtag(response.headers.get("etag") ?? etag);
      const savedProfile = result.profile ?? payload;
      setProfile(savedProfile);
      setIsNewProfile(false);
      setSkillsText(savedProfile.skills.join(", "));
      setStatus("Profile saved.");
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not save your profile.");
      requestAnimationFrame(() => errorRef.current?.focus());
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <main className="mx-auto max-w-4xl px-6 py-12" aria-busy="true">Loading profile…</main>;
  }

  if (loadError) {
    return (
      <main className="mx-auto max-w-4xl px-6 py-12">
        <h1 className="text-3xl font-bold">Profile</h1>
        <p role="alert" className="mt-4 text-destructive">{loadError}</p>
        <button className="mt-4 rounded-md bg-primary px-4 py-2 font-semibold text-on-primary" onClick={() => void loadProfile()}>
          Retry
        </button>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <a className="text-sm font-semibold text-primary underline" href="/">← Overview</a>
      <h1 className="mt-4 text-3xl font-bold">Your profile</h1>
      <p className="mt-2 text-muted-foreground">Use your own words. Evidence bullets stay unchanged and can be cited in job matches.</p>

      {isNewProfile && (
        <div className="mt-6 rounded-xl border border-border bg-card p-5">
          <p>You haven’t added a profile yet.</p>
          <a className="mt-3 inline-block rounded-md bg-primary px-4 py-2 font-semibold text-on-primary" href="#profile-form">Start your profile</a>
        </div>
      )}

      <form id="profile-form" className="mt-8 space-y-6" onSubmit={submit}>
        <div ref={errorRef} tabIndex={-1} role="alert" aria-live="assertive" hidden={!saveError} className="rounded-md border border-destructive bg-card p-4 text-destructive">
          <h2 className="font-semibold">There is a problem saving your profile</h2>
          <p className="mt-1">{saveError}</p>
        </div>
        <p className="sr-only" role="status" aria-live="polite">{status}</p>

        <fieldset disabled={saving} className="rounded-xl border border-border bg-card p-6">
          <legend className="px-2 text-lg font-semibold">Identity</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1 font-medium" htmlFor="name">Name
              <input id="name" required value={profile.name} onChange={(event) => updateField("name", event.target.value)} className="rounded-md border border-border px-3 py-2 font-normal" />
            </label>
            <label className="grid gap-1 font-medium" htmlFor="email">Email
              <input id="email" type="email" value={profile.email} onChange={(event) => updateField("email", event.target.value)} className="rounded-md border border-border px-3 py-2 font-normal" />
            </label>
            <label className="grid gap-1 font-medium" htmlFor="phone">Phone
              <input id="phone" type="tel" value={profile.phone} onChange={(event) => updateField("phone", event.target.value)} className="rounded-md border border-border px-3 py-2 font-normal" />
            </label>
            <label className="grid gap-1 font-medium" htmlFor="links">Links <span className="font-normal text-muted-foreground">Comma-separated</span>
              <input id="links" value={linksText} onChange={(event) => setLinksText(event.target.value)} className="rounded-md border border-border px-3 py-2 font-normal" />
            </label>
            <label className="grid gap-1 font-medium sm:col-span-2" htmlFor="summary">Profile summary
              <textarea id="summary" rows={3} value={profile.summary} onChange={(event) => updateField("summary", event.target.value)} className="rounded-md border border-border px-3 py-2 font-normal" />
            </label>
          </div>
        </fieldset>

        <fieldset disabled={saving} className="rounded-xl border border-border bg-card p-6">
          <legend className="px-2 text-lg font-semibold">Skills</legend>
          <label className="grid gap-1 font-medium" htmlFor="skills">Skills <span className="font-normal text-muted-foreground">Comma-separated</span>
            <input id="skills" value={skillsText} onChange={(event) => setSkillsText(event.target.value)} className="rounded-md border border-border px-3 py-2 font-normal" />
          </label>
        </fieldset>

        <fieldset disabled={saving} className="rounded-xl border border-border bg-card p-6">
          <legend className="px-2 text-lg font-semibold">Experience</legend>
          <div className="space-y-5">
            {profile.experiences.map((experience, index) => (
              <div key={experience.id} className="rounded-lg border border-border p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="grid gap-1" htmlFor={`experience-role-${index}`}>Role
                    <input id={`experience-role-${index}`} value={experience.role} onChange={(event) => updateExperience(index, { role: event.target.value })} className="rounded-md border border-border px-3 py-2" />
                  </label>
                  <label className="grid gap-1" htmlFor={`experience-company-${index}`}>Company
                    <input id={`experience-company-${index}`} value={experience.company} onChange={(event) => updateExperience(index, { company: event.target.value })} className="rounded-md border border-border px-3 py-2" />
                  </label>
                  <label className="grid gap-1" htmlFor={`experience-start-${index}`}>Start
                    <input id={`experience-start-${index}`} type="month" value={experience.start} onChange={(event) => updateExperience(index, { start: event.target.value })} className="rounded-md border border-border px-3 py-2" />
                  </label>
                  <label className="grid gap-1" htmlFor={`experience-end-${index}`}>End <span className="text-muted-foreground">Leave blank if current</span>
                    <input id={`experience-end-${index}`} type="month" value={experience.end ?? ""} onChange={(event) => updateExperience(index, { end: event.target.value || null })} className="rounded-md border border-border px-3 py-2" />
                  </label>
                </div>
                <div className="mt-4 space-y-3">
                  {experience.bullets.map((bullet, bulletIndex) => (
                    <div key={bullet.id} className="grid justify-items-start gap-1">
                      <label className="grid w-full gap-1" htmlFor={`experience-${index}-bullet-${bulletIndex}`}>Evidence bullet
                        <textarea id={`experience-${index}-bullet-${bulletIndex}`} rows={2} value={bullet.text} onChange={(event) => updateExperience(index, { bullets: experience.bullets.map((item, i) => i === bulletIndex ? { ...item, text: event.target.value } : item) })} className="rounded-md border border-border px-3 py-2" />
                      </label>
                      <button type="button" className="text-sm font-semibold text-destructive underline" aria-label={`Remove evidence bullet ${bulletIndex + 1} from ${experience.role || "experience"}`} onClick={() => updateExperience(index, { bullets: experience.bullets.filter((_, i) => i !== bulletIndex) })}>Remove bullet</button>
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex flex-wrap gap-3">
                  <button type="button" className="font-semibold text-primary underline" onClick={() => updateExperience(index, { bullets: [...experience.bullets, { id: newId(), text: "" }] })}>Add evidence bullet</button>
                  <button type="button" className="font-semibold text-destructive underline" onClick={() => updateField("experiences", profile.experiences.filter((_, i) => i !== index))}>Remove experience</button>
                </div>
              </div>
            ))}
          </div>
          <button type="button" className="mt-4 rounded-md border border-border px-3 py-2 font-semibold" onClick={() => updateField("experiences", [...profile.experiences, { id: newId(), role: "", company: "", start: "", end: null, bullets: [] }])}>Add experience</button>
        </fieldset>

        <fieldset disabled={saving} className="rounded-xl border border-border bg-card p-6">
          <legend className="px-2 text-lg font-semibold">Projects</legend>
          <div className="space-y-5">
            {profile.projects.map((project, index) => (
              <div key={project.id} className="rounded-lg border border-border p-4">
                <label className="grid gap-1" htmlFor={`project-name-${index}`}>Project name
                  <input id={`project-name-${index}`} value={project.name} onChange={(event) => updateProject(index, { name: event.target.value })} className="rounded-md border border-border px-3 py-2" />
                </label>
                <div className="mt-4 space-y-3">
                  {project.bullets.map((bullet, bulletIndex) => (
                    <div key={bullet.id} className="grid justify-items-start gap-1">
                      <label className="grid w-full gap-1" htmlFor={`project-${index}-bullet-${bulletIndex}`}>Evidence bullet
                        <textarea id={`project-${index}-bullet-${bulletIndex}`} rows={2} value={bullet.text} onChange={(event) => updateProject(index, { bullets: project.bullets.map((item, i) => i === bulletIndex ? { ...item, text: event.target.value } : item) })} className="rounded-md border border-border px-3 py-2" />
                      </label>
                      <button type="button" className="text-sm font-semibold text-destructive underline" aria-label={`Remove evidence bullet ${bulletIndex + 1} from ${project.name || "project"}`} onClick={() => updateProject(index, { bullets: project.bullets.filter((_, i) => i !== bulletIndex) })}>Remove bullet</button>
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex flex-wrap gap-3">
                  <button type="button" className="font-semibold text-primary underline" onClick={() => updateProject(index, { bullets: [...project.bullets, { id: newId(), text: "" }] })}>Add evidence bullet</button>
                  <button type="button" className="font-semibold text-destructive underline" onClick={() => updateField("projects", profile.projects.filter((_, i) => i !== index))}>Remove project</button>
                </div>
              </div>
            ))}
          </div>
          <button type="button" className="mt-4 rounded-md border border-border px-3 py-2 font-semibold" onClick={() => updateField("projects", [...profile.projects, { id: newId(), name: "", bullets: [] }])}>Add project</button>
        </fieldset>

        <fieldset disabled={saving} className="rounded-xl border border-border bg-card p-6">
          <legend className="px-2 text-lg font-semibold">Education</legend>
          <div className="space-y-4">
            {profile.education.map((education, index) => (
              <div key={education.id} className="grid gap-3 rounded-lg border border-border p-4 sm:grid-cols-2">
                <label className="grid gap-1" htmlFor={`education-school-${index}`}>School
                  <input id={`education-school-${index}`} value={education.school} onChange={(event) => updateEducation(index, { school: event.target.value })} className="rounded-md border border-border px-3 py-2" />
                </label>
                <label className="grid gap-1" htmlFor={`education-credential-${index}`}>Credential
                  <input id={`education-credential-${index}`} value={education.credential} onChange={(event) => updateEducation(index, { credential: event.target.value })} className="rounded-md border border-border px-3 py-2" />
                </label>
                <label className="grid gap-1" htmlFor={`education-year-${index}`}>Year
                  <input id={`education-year-${index}`} value={education.year} onChange={(event) => updateEducation(index, { year: event.target.value })} className="rounded-md border border-border px-3 py-2" />
                </label>
                <button type="button" className="self-end justify-self-start font-semibold text-destructive underline" onClick={() => updateField("education", profile.education.filter((_, i) => i !== index))}>Remove education</button>
              </div>
            ))}
          </div>
          <button type="button" className="mt-4 rounded-md border border-border px-3 py-2 font-semibold" onClick={() => updateField("education", [...profile.education, { id: newId(), school: "", credential: "", year: "" }])}>Add education</button>
        </fieldset>

        <fieldset disabled={saving} className="rounded-xl border border-border bg-card p-6">
          <legend className="px-2 text-lg font-semibold">Preferences</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1" htmlFor="target-titles">Target titles <span className="text-muted-foreground">Comma-separated</span>
              <input id="target-titles" value={targetTitlesText} onChange={(event) => setTargetTitlesText(event.target.value)} className="rounded-md border border-border px-3 py-2" />
            </label>
            <label className="grid gap-1" htmlFor="employment-types">Employment types <span className="text-muted-foreground">Comma-separated</span>
              <input id="employment-types" value={employmentTypesText} onChange={(event) => setEmploymentTypesText(event.target.value)} className="rounded-md border border-border px-3 py-2" />
            </label>
            <label className="grid gap-1" htmlFor="minimum-salary">Minimum salary (SGD)
              <input id="minimum-salary" type="number" min="0" value={profile.preferences.minSalary ?? ""} onChange={(event) => updateField("preferences", { ...profile.preferences, minSalary: event.target.value === "" ? null : Number(event.target.value) })} className="rounded-md border border-border px-3 py-2" />
            </label>
          </div>
        </fieldset>

        <div className="flex items-center gap-4">
          <button type="submit" disabled={saving} className="rounded-md bg-primary px-5 py-3 font-semibold text-on-primary disabled:opacity-60">
            {saving ? "Saving…" : "Save profile"}
          </button>
          <p role="status" aria-live="polite" className="text-sm text-accent">{status}</p>
        </div>
      </form>
    </main>
  );
}
