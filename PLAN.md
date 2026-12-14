# Hanta — Personal AI Job Hunt Assistant (v0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A local, single-user web app that pulls Singapore job postings from MyCareersFuture (MCF), scores fit against the user's profile with visible evidence, aggregates skill demand and gaps, suggests adjacent roles, generates an evidence-only tailored resume (fixed template), tracks applications, and produces a review page — doubling as a portfolio product demonstrating AI product-building skill.

**Architecture:** Next.js App Router (all LLM + MCF calls server-side), SQLite (better-sqlite3) as the only store, plain-fetch LLM client against the OpenCode Go API. Two-tier matching: a free SQL/JS prescore (skill-set overlap) orders the job list; the LLM rubric analysis runs only on jobs the user saves. Demo data is seedable for portfolio walkthroughs.

**Tech Stack:** Next.js 15 (App Router, TS strict), Tailwind CSS, better-sqlite3, zod, lucide-react, Vitest. No other runtime deps (no AI SDK — plain `fetch`).

**Spec:** This document is self-contained. Decisions recorded under "Decisions locked with the user" were made in conversation; do not re-litigate them.

## Decisions locked with the user (do not re-litigate)

1. **Local v0.** Runs on the user's machine (`npm run dev`). No auth, no accounts, no telemetry, no cloud deploy. Hosted beta is a later, separate phase.
2. **MCF is the only job source in v0.** Its JSON endpoint is undocumented but live and public; use is **personal/local only**. Do not add LinkedIn (its User Agreement §8.2 prohibits scraping) or any other source.
3. **Public release is conditional.** MCF's Terms of Use restrict reproducing/exploiting site content. The README must state: personal prototype; do not deploy publicly without confirming permission from SWDA or licensing a feed. Do not republish MCF data anywhere.
4. **LLM = OpenCode Go subscription API** with the user's existing key. Server-side only. Must use a **zero-data-retention model** (0 days in OpenCode's privacy table). Default `glm-5.3`, fallback `kimi-k3`.
5. **Portfolio purpose.** The product must be demoable to hiring managers with fictional seed data, explainable (evidence, rubric, sample sizes), and documented (product story, data flow, limitations). Explainability is a feature, not polish.
6. **One fixed resume template** (single-column ATS, ≤2 pages, no near-empty last page). No template picker, no cover letters in v0.

## Global Constraints

- **Node 20+, TypeScript strict, conventional commits.** One commit per task-step; never commit `.env*`.
- **Secrets:** `OPENCODE_API_KEY` lives only in `.env.local` (gitignored); commit `.env.example`. Key never reaches the client bundle.
- **ZDR gate:** before first LLM call, fetch `GET https://opencode.ai/inference/go/v1/models` and confirm the configured model is listed; the README links https://opencode.ai/docs/console/go#privacy and the chosen model must show **0 days** retention there. If `glm-5.3` is absent, use `kimi-k3`; if neither, stop and report.
- **MCF etiquette:** ≥1000ms between requests; ≤3 result pages per keyword per pull; 1 retry on 5xx/timeout then move on; never call `/increment-job-post-view-count` or `/v2/analytics/clickstream`; identify as the site does with header `mcf-client: jobseeker`.
- **Evidence-first AI:** any AI statement about the user's experience must carry a `sourceId` that exists in the stored profile; any quote attributed to a job posting must validate against the stored job text (normalized). Invalid → not displayed.
- **Honesty in numbers:** every percentage/rate shows its `n`. Below 10 samples → "too few for trends" warning. Never show a bare score without its breakdown.
- **No invention:** prompts must instruct the model to return `"unclear"` rather than guess; `unclear` is a valid, displayed label.
- **Design tokens (fixed):** `--color-primary:#0369A1; --color-on-primary:#FFFFFF; --color-secondary:#0EA5E9; --color-accent:#16A34A; --color-background:#F0F9FF; --color-foreground:#0C4A6E; --color-card:#FFFFFF; --color-card-foreground:#0C4A6E; --color-muted:#E7EFF5; --color-muted-foreground:#475569; --color-border:#BAE6FD; --color-destructive:#DC2626; --color-ring:#0369A1`. Fonts: Fira Sans (UI), Fira Code (numbers, mono). Flat design: no gradients, no shadows; transitions 150–200ms ease. Light mode only in v0. Icons: lucide-react only, never emoji. Text contrast ≥4.5:1 (foreground `#0C4A6E` on `#F0F9FF` and `#475569` on `#FFFFFF` pass). Visible `:focus-visible` ring. `prefers-reduced-motion` disables transitions.
- **Sanitize MCF HTML:** store raw `description` HTML but strip tags to text for display, LLM input, and evidence matching (helper `htmlToText`). Never `dangerouslySetInnerHTML`.

## Out of scope for v0 (do not build)

Auth/multi-user, cloud deploy, email/Gmail or calendar integration, auto-apply, cover letters, multiple resume templates, dark mode, i18n, streaming LLM UI, any job source besides MCF, publishing or exporting MCF data outside the local machine, telemetry of any kind.

## Data Model (SQLite, `data/hanta.db`; gitignore `data/`)

```
profile(id INTEGER PK CHECK(id=1), json TEXT NOT NULL)          -- one row, zod-validated JSON blob
jobs(uuid TEXT PK, title, company, salary_min, salary_max, employment_types, position_level,
     categories, skills_json, description_html, posted_at, expires_at, url,
     first_seen_at, last_seen_at, status TEXT DEFAULT 'new',    -- 'new' | 'saved' | 'dismissed'
     prescore INTEGER)                                          -- 0..100, set on pull
applications(job_uuid TEXT PK REFERENCES jobs(uuid), stage TEXT, -- 'applied'|'screening'|'interview'|'offer'|'rejected'|'withdrawn'
     applied_at, updated_at, notes TEXT DEFAULT '')
analyses(job_uuid TEXT PK REFERENCES jobs(uuid), requirements_json, match_json,
     score INTEGER, summary TEXT, model TEXT, created_at)
suggestions(id INTEGER PK AUTOINCREMENT, kind TEXT, value TEXT, rationale TEXT,
     status TEXT DEFAULT 'pending', created_at)                  -- kind 'adjacent_role'; status 'pending'|'accepted'|'dismissed'
pulls(id INTEGER PK AUTOINCREMENT, started_at, ok INTEGER, keywords_json,
     new_count INTEGER, error TEXT)
settings(key TEXT PK, value TEXT)                                -- pull_keywords, days_window, llm_model, demo_mode
```

**Profile JSON shape (zod `ProfileSchema`, `src/lib/profileSchema.ts`):**
```ts
{ name: string; email: string; phone: string; links: string[];
  summary: string;
  skills: string[];                                  // lowercase-normalized
  experiences: { id: string; role: string; company: string; start: string; end: string | null;
                 bullets: string[] }[];               // bullets = raw evidence, never AI-rewritten in store
  projects: { id: string; name: string; bullets: string[] }[];
  education: { id: string; school: string; credential: string; year: string }[];
  preferences: { targetTitles: string[]; employmentTypes: string[]; minSalary: number | null } }
```

## External interfaces (pin these)

**MCF** (verify live at build time — undocumented, may drift):
- Search: `POST https://api.mycareersfuture.gov.sg/v2/search?limit=100&page={n}` with headers `content-type: application/json`, `mcf-client: jobseeker`; body `{"sessionId":"","search":<kw>,"sortBy":["new_posting_date"]}` plus `"employmentTypes":[...]` only when non-empty. `page` is 0-based; stop when `results.length < 100`.
- Detail: `GET https://api.mycareersfuture.gov.sg/v2/jobs/{uuid}` with `mcf-client: jobseeker`.
- Normalize per result: `uuid, title, postedCompany.name (fallback hiringCompany.name), salary.minimum/maximum/type.salaryType, employmentTypes[].employmentType, positionLevels[].position, categories[].category, skills[].skill, description, address.districts[0].location, metadata.newPostingDate, metadata.expiryDate, metadata.jobDetailsUrl`.

**OpenCode Go** (user's subscription):
- Model check: `GET https://opencode.ai/inference/go/v1/models` (no auth needed to list; docs https://opencode.ai/docs/console/go).
- Chat: OpenAI-compatible `POST {base}/chat/completions` with `Authorization: Bearer $OPENCODE_API_KEY`. **At build time** confirm the exact base path from the docs' model table (either `https://opencode.ai/inference/go/v1` or `.../openai/v1`) with a 1-token `"Say hi"` call, and pin it in `src/lib/llm.ts` with a comment.
- Defaults: `temperature: 0.1`, strict-JSON system instruction, `response_format: {type:"json_object"}` if accepted (else prompt-only). Validate every response with zod; on parse failure retry once with the zod error appended, then fail soft.

## Matching rubric (fixed)

- LLM extracts requirements: `{text, category: 'must_have'|'preferred'|'responsibility', quote}` from the job description text.
- LLM labels each requirement against profile evidence: `'supported' | 'transferable' | 'unclear' | 'gap'`, plus `evidenceId` (profile experience/project id) or null.
- Score: weights `must_have=3, preferred=1` (responsibilities displayed but unweighted); label values `supported=1.0, transferable=0.6, unclear=0.3, gap=0`. `score = round(100 * Σ(weight·value) / Σ(weight))`, `null` if no weighted items. UI always shows the per-requirement table beside the score.
- Prescore (no LLM, on pull): `100 * |profile.skills ∩ job.skills| / max(1, |job.skills|)`.

## Skill priority (fixed, deterministic)

Across jobs with an analysis: per skill — `mustHaveCount`, `preferredCount`, `priority = 3*mustHaveCount + 1*preferredCount`. Top 10 shown with counts and `n = analyzed jobs`; `n < 10` → render the small-sample warning.

---

### Task 0: Scaffold, tokens, DB, env

**Files:** Create `package.json`, `tsconfig.json`, `next.config.ts`, `tailwind.config.ts`, `postcss.config.mjs`, `src/app/layout.tsx`, `src/app/globals.css`, `.gitignore`, `.env.example`, `src/lib/db.ts`, `vitest.config.ts`.

**Interfaces (Produced, used by all tasks):**
- `src/lib/db.ts` → `getDB(): Database` (opens `data/hanta.db`, runs `PRAGMA journal_mode=WAL` and the schema DDL above idempotently via `CREATE TABLE IF NOT EXISTS`).

- [ ] **Step 1:** `npm create next-app` (TS, App Router, Tailwind) into the repo root; add `better-sqlite3 zod lucide-react` and `-D vitest @types/better-sqlite3`; `git init`.
- [ ] **Step 2:** Write `globals.css` with the pinned design tokens as CSS variables + Tailwind mapping; base font imports (Fira Sans/Fira Code via `next/font` or Google Fonts link); reduced-motion media query; `:focus-visible` ring style.
- [ ] **Step 3:** Write `src/lib/db.ts` with full schema DDL. Failing test `tests/db.test.ts`: `getDB()` creates all 7 tables and `profile` row insert/select round-trips. Run `npx vitest run tests/db.test.ts` → fail → implement → pass.
- [ ] **Step 4:** `.env.example` with `OPENCODE_API_KEY=` and `LLM_MODEL=glm-5.3`; `.gitignore` adds `data/`, `.env*` (not `.env.example`), `node_modules`, `.next`.
- [ ] **Step 5:** Commit `chore: scaffold hanta v0`.

### Task 1: Profile store + editor page

**Files:** Create `src/lib/profileSchema.ts`, `src/lib/profile.ts`, `src/app/profile/page.tsx`, `src/app/api/profile/route.ts`.

**Interfaces:**
- Produces: `getProfile(): Profile | null`, `saveProfile(p: Profile): void` (validates with `ProfileSchema`, writes `{id:1, json}`), `htmlToText(html: string): string` (strip tags, decode entities, collapse whitespace).
- `ProfileSchema` exactly as in the Data Model section; skill strings normalized to lowercase trim on save.

- [ ] **Step 1:** Failing test `tests/profile.test.ts`: `saveProfile(validProfile)` then `getProfile()` deep-equals input; `saveProfile(missingName)` throws zod error; skills are lowercased.
- [ ] **Step 2:** Run → fail → implement schema + store → pass.
- [ ] **Step 3:** `GET/PUT /api/profile` (PUT returns 400 with first zod issue on invalid). Page: form sections (Identity, Skills as comma/tag input, Experiences/Projects/Education with add/remove, Preferences with targetTitles list). Empty state when `getProfile()` is null shows a "Start your profile" CTA. No `dangerouslySetInnerHTML`; textareas only.
- [ ] **Step 4:** Manual check `npm run dev` → save a profile, reload, persists. Commit `feat: profile store and editor`.

### Task 2: MCF client + pull pipeline

**Files:** Create `src/lib/mcf.ts`, `src/lib/pull.ts`, `src/app/api/pull/route.ts`, CLI `scripts/pull.ts` (npm script `pull`).

**Interfaces:**
- Consumes: `getProfile()`, `getDB()`.
- Produces: `searchJobs(kw: string, page: number): Promise<McfRawResult[]>`, `fetchJobDetail(uuid: string): Promise<McfRawJob>` (throttled ≥1000ms via a module-level timestamp queue; 1 retry on 5xx/network error), `normalizeJob(raw: McfRawResult): NormalizedJob`, `runPull(): Promise<PullResult>` where `PullResult = {ok: boolean, newCount: number, error?: string}` — iterates `settings.pull_keywords` (seeded from `profile.preferences.targetTitles`), filters `posted_at >= now - settings.days_window` (default 7), upserts by `uuid` (never overwrites `status`), sets `prescore` from profile skills, writes a `pulls` row.

- [ ] **Step 1:** Failing test `tests/mcf.test.ts` with fixture `tests/fixtures/mcf-result.json` (a captured, sanitized search result): `normalizeJob` maps all pinned fields; missing `salary`/`hiringCompany` → nulls, never throws. Second fixture with `newPostingDate` older than window → `runPull` (mocked fetch) stores 0.
- [ ] **Step 2:** Failing test `tests/pull.test.ts`: two keywords return the same uuid → `runPull` inserts 1 row (`newCount: 1`); an existing `status='saved'` row is re-pulled without status reset.
- [ ] **Step 3:** Run both → fail → implement → pass (mock global `fetch`; assert throttle delay via fake timers).
- [ ] **Step 4:** `POST /api/pull` → `runPull()`; "Pull now" button on `/jobs` shows spinner then toast with `newCount` or error; pull history (last 10 rows) in a collapsible on `/` Overview. `npm run pull` runs the same function for OS cron.
- [ ] **Step 5:** Live smoke once: pull with one keyword, confirm rows in `jobs`. Commit `feat: MCF pull pipeline`.

### Task 3: Jobs list + detail with prescore

**Files:** Create `src/app/jobs/page.tsx`, `src/app/jobs/[uuid]/page.tsx`, `src/lib/jobsQuery.ts`.

**Interfaces:**
- Consumes: `getDB()`.
- Produces: `listJobs({status?, sortBy: 'prescore'|'posted_at', limit}): JobRow[]`, `getJob(uuid): JobDetail | null`.

- [ ] **Step 1:** Failing test `tests/jobsQuery.test.ts`: seeded rows sort correctly by prescore desc and posted_at desc; `status` filter excludes others.
- [ ] **Step 2:** Implement → pass.
- [ ] **Step 3:** `/jobs`: cards (title, company, salary range, district, employment types, posted date, prescore chip, status chip); filters: status tabs (new/saved/dismissed) + sort select; never hidden filters. Card click → `/jobs/[uuid]`: full text (via `htmlToText`), MCF skills as chips (highlight ∩ profile skills), salary, expiry, source link, actions: Save / Dismiss / Applied (Task 8 wires stages). No-jobs empty state → "Pull now" CTA.
- [ ] **Step 4:** Commit `feat: jobs list and detail`.

### Task 4: LLM helper (OpenCode Go, ZDR-gated)

**Files:** Create `src/lib/llm.ts`.

**Interfaces:**
- Produces: `listGoModels(): Promise<string[]>`; `assertZdrModel(model: string): Promise<void>` (throws if model missing from list; note in thrown error: "verify retention at opencode.ai/docs/console/go#privacy"); `callLLM<T>(opts: {system: string, user: string, schema: z.ZodType<T>, maxTokens?: number}): Promise<T>` — temperature 0.1, strict-JSON instruction, zod-validate, on failure retry once with the zod error appended to the user turn, then throw `LLMError`. Reads `process.env.OPENCODE_API_KEY` and `LLM_MODEL` (default `glm-5.3`).

- [ ] **Step 1:** Failing test `tests/llm.test.ts` (mock fetch): valid JSON → parsed object; garbage then valid → succeeds on retry; garbage twice → throws `LLMError`; missing key → throws before fetch.
- [ ] **Step 2:** Implement → pass. **Then one live check:** `assertZdrModel('glm-5.3')` plus a 1-token chat call to confirm the exact chat path; fix the pinned base URL/comment if needed.
- [ ] **Step 3:** Commit `feat: ZDR-gated OpenCode Go LLM helper`.

### Task 5: Job analysis (extraction + match + evidence validation)

**Files:** Create `src/lib/analyze.ts`, `src/app/api/jobs/[uuid]/analyze/route.ts`, resume section on job detail in Task 3's page.

**Interfaces:**
- Consumes: `callLLM`, `getProfile`, `getJob`, `htmlToText`.
- Produces: `analyzeJob(uuid: string): Promise<Analysis>` where
  `Analysis = {requirements: {text, category, quote, label, evidenceId|null}[], score: number|null, summary: string, model: string}`; quote validation: `verifyQuote(quote, jobText)`: lowercase + collapse whitespace both sides; substring → true. Invalid quotes → that requirement's quote dropped from display (label kept). `evidenceId` must exist in profile (experiences/projects ids) else nulled. Score per the rubric. Persists to `analyses` and flips `jobs.status` to `'saved'`.

- [ ] **Step 1:** Failing test `tests/analyze.test.ts` with a scripted mock `callLLM`: score math matches the pinned formula (mixed labels/categories); `evidenceId: 'does-not-exist'` → nulled; `verifyQuote` true for exact, true for whitespace/case drift, false for fabricated text.
- [ ] **Step 2:** Implement → pass.
- [ ] **Step 3:** Job detail: "Save & analyze" button → spinner → renders requirement table (label chips color-coded: supported=accent, transferable=secondary, gap=destructive, unclear=muted) with quotes, score with breakdown, one-line summary. Failure → "Analysis failed — retry" keeps the job visible and unanalyzed. Pending state shows "Analyzing…", never 0.
- [ ] **Step 4:** Live smoke on one real saved job; eyeball quotes against the posting. Commit `feat: evidence-validated job analysis`.

### Task 6: Insights — skill demand & priorities

**Files:** Create `src/lib/aggregate.ts`, `src/app/insights/page.tsx`.

**Interfaces:**
- Consumes: `analyses`, `jobs`, `getProfile`.
- Produces: `skillDemand(): {rows: {skill, mustHaveCount, preferredCount, priority, gapForUser: boolean}[], n: number}` — over analyzed saved jobs, per the pinned formula; `n` = count of analyzed jobs.

- [ ] **Step 1:** Failing test `tests/aggregate.test.ts`: 3 seeded analyses → counts/priority correct; `n=3` → `smallSample=true`.
- [ ] **Step 2:** Implement → pass.
- [ ] **Step 3:** `/insights`: table of top 10 by priority (counts shown, "you have it" vs "gap for you" via profile.skills); headline `Based on n analyzed jobs` with the small-sample warning when `n<10`; below it, a plain "what this can't tell you yet" note (personal sample ≠ market). n=0 → empty state CTA to jobs.
- [ ] **Step 4:** Commit `feat: skill demand insights`.

### Task 7: Adjacent role suggestions

**Files:** Create `src/lib/suggest.ts`, `src/app/api/suggestions/route.ts`, suggestions panel on `/insights`.

**Interfaces:**
- Consumes: `callLLM`, `getProfile`, recent `jobs` titles.
- Produces: `suggestAdjacentRoles(): Promise<Suggestion[]>` — LLM sees profile summary+skills, current targetTitles, and the 30 most recent pulled job titles; returns ≤5 `{value, rationale}` grounded only in that input; stored `status:'pending'`. `actOnSuggestion(id, 'accepted'|'dismissed')` — accepted values are appended to `settings.pull_keywords`.

- [ ] **Step 1:** Failing test `tests/suggest.test.ts`: mock LLM returning 6 suggestions → only 5 stored; `actOnSuggestion(id,'accepted')` appends keyword and flips status.
- [ ] **Step 2:** Implement → pass.
- [ ] **Step 3:** `/insights` panel: "Roles you might be missing" — each suggestion with rationale, Accept/Dismiss buttons; accepted ones show "added to your pulls". A note: suggestions are hypotheses from your own pull, not market claims.
- [ ] **Step 4:** Commit `feat: adjacent role suggestions`.

### Task 8: Applications + Overview funnel

**Files:** Create `src/lib/applications.ts`, `src/app/api/jobs/[uuid]/stage/route.ts`, wire stage UI on job detail, Overview sections in `src/app/page.tsx`.

**Interfaces:**
- Produces: `setStage(uuid, stage)` (upsert `applications`; stage order `applied < screening < interview < offer`; rejected/withdrawn terminal), `funnel(): {saved, applied, screening, interview, offer, rejected, withdrawn, responseRate: {value, n} | null}` where responseRate = (interview+rejected)/applied.
- `nextAction(state): string` (pure): no profile → "Create your profile"; no jobs → "Pull jobs"; jobs but none saved → "Review new jobs"; saved unanalyzed → "Analyze saved jobs"; else "Check weekly review". Rendered as a prominent card on `/`.

- [ ] **Step 1:** Failing tests `tests/applications.test.ts` (funnel math with seeded stages; responseRate null when applied=0) and `tests/nextAction.test.ts` (each state branch).
- [ ] **Step 2:** Implement → pass.
- [ ] **Step 3:** Job detail: stage select (with date+notes on applied); `/` Overview: nextAction card, funnel strip (counts only, each labeled), last pulls (from Task 2), link to `/review`.
- [ ] **Step 4:** Commit `feat: application tracking and overview`.

### Task 9: Tailored resume (fixed template, evidence-only, ≤2 pages)

**Files:** Create `src/lib/resume.ts`, `src/app/jobs/[uuid]/resume/page.tsx`, `src/app/api/jobs/[uuid]/resume/route.ts`.

**Interfaces:**
- Consumes: `callLLM`, `getProfile`, `getJob`, `analyses`.
- Produces: `buildResume(uuid): Promise<ResumeDoc>` where
  `ResumeDoc = {summary: string, skills: string[], experience: {sourceId, role, company, dates, bullets: {text, sourceId}[]}[], projects: {name, bullets}[], education: []}` — every bullet and the summary carry `sourceId` into `ProfileSchema` ids (summary uses the top experience id); zod schema enforces it. Validation drops bullets whose `sourceId` doesn't exist (no retry loop — fewer bullets, never invented ones). Fixed render: single column, Fira Sans, sections Header/Summary/Core Skills/Experience/Projects/Education; `@media print` A4, 1.5cm margins.
- Page-fit: render server-side estimate = Σ char counts / 3200 chars-per-page (calibrated in Step 3); >2 pages → one retry with "must fit 2 pages, drop least relevant content"; still >2 → render anyway with a visible "over 2 pages — trim manually" warning. Last page <55% full → "thin last page" warning with suggestion to include one more project bullet. Both warnings non-blocking (user is the editor).

- [ ] **Step 1:** Failing test `tests/resume.test.ts`: mock LLM bullet with unknown `sourceId` → dropped; all-valid doc passes; char-estimate: 3500 chars → `pages=2, lastPageFill≈0.09` → thin-page flag; 7000 chars → over-2-pages flag.
- [ ] **Step 2:** Implement → pass.
- [ ] **Step 3:** Build the print page; calibrate chars-per-page by printing one real doc and adjusting the constant (note the calibration in a comment). Button on job detail: "Tailored resume" → opens in new tab with a "Print / Save as PDF" button. Show the target job title in the summary line and nothing else job-specific (per-company tailoring stays minimal).
- [ ] **Step 4:** Commit `feat: evidence-only tailored resume`.

### Task 10: Review page (merged weekly/monthly)

**Files:** Create `src/lib/review.ts`, `src/app/review/page.tsx`.

**Interfaces:**
- Produces: `buildReview(): Promise<ReviewDoc>` — deterministic part from `funnel()` + `skillDemand()` + stage dates (median days applied→interview when n>0); narrative part via `callLLM` with a zod schema `{observations: string[], suggestedProfileUpdates: string[], suggestedLearning: string[], caveats: string[]}`; system prompt pins: "only cite numbers provided; if n<10 for any metric, put that in caveats; suggest profile updates only when evidence supports them".

- [ ] **Step 1:** Failing test `tests/review.test.ts`: mock LLM returns an observation citing a metric not in the input → the deterministic metrics render but the narrative section is suppressed with "narrative unavailable (validation failed)" (server re-checks: each observation must contain ≥1 provided metric token).
- [ ] **Step 2:** Implement → pass.
- [ ] **Step 3:** `/review`: metrics strip first, narrative after, "Generated {date} — on demand, nothing is scheduled" note.
- [ ] **Step 4:** Commit `feat: review page`.

### Task 11: Demo seed + states polish

**Files:** Create `fixtures/demo-profile.json`, `fixtures/demo-jobs.json`, `scripts/seed-demo.ts` (npm script `seed:demo`), `src/lib/demoMode.ts`; polish empty/loading/error states across pages.

**Spec:** Fictional persona "Alex Tan" (5y data analyst → targeting Forward Deployed Engineer / ML Engineer in SG; skills: python, sql, pandas, airflow, sklearn, docker, aws…). Demo jobs: ≥20 records in MCF normalized shape, companies renamed to clearly fictional names, plausible SG salary ranges, one job pre-analyzed, 6 applications across stages, 2 accepted + 1 pending adjacent-role suggestions. `settings.demo_mode='1'` while active → persistent "Demo data" banner; `npm run seed:demo -- --clear` removes demo rows and the flag. Never mix: seeding refuses to run if a real profile exists unless `--force` (prints what stays untouched).

- [ ] **Step 1:** Failing test `tests/demo.test.ts`: seed on empty DB → counts (profile=1, jobs≥20, applications=6, analyses=1); refuses without `--force` when profile exists; `--clear` restores empty (demo rows only).
- [ ] **Step 2:** Implement → pass.
- [ ] **Step 3:** Audit every page for: loading state (skeleton or spinner), error state (message + retry, never a blank screen), empty state with a next action. Fix what's missing.
- [ ] **Step 4:** Commit `feat: demo seed and state polish`.

### Task 12: README + product story + verification pass

**Files:** Create `README.md`.

**Sections (fixed):** 1) Product story — the problem (overwhelmed by divergent job requirements, unclear what to learn next), the loop (pull → evidence-based fit → skill priorities → tailored resume → track → review), who it's for. 2) Quickstart — `.env.local`, `npm i`, `npm run dev`, seed demo. 3) How matching works — the rubric table, prescore vs LLM analysis, evidence validation. 4) Data & AI flow — what leaves the machine (job text + profile summary → OpenCode Go on a 0-retention model; MCF requests from your IP; nothing else), local-only storage. 5) Legality & limits — MCF endpoint is undocumented; personal prototype; do not deploy publicly without SWDA permission; no LinkedIn by design; small-sample caveats. 6) Roadmap — hosted beta (auth, opt-in analytics, BYO-key decision), more sources, scheduling.

- [ ] **Step 1:** Write README with all six sections.
- [ ] **Step 2:** Full pass: `npx vitest run` green; `npm run build` green; manual smoke with demo data (pull → save → analyze → insights → resume → stage → review) end-to-end; confirm `.env.local` untracked (`git status`).
- [ ] **Step 3:** Commit `docs: product story and runbook`.

## Review Focus — failure modes the spec implies (tests pinned above)

1. **MCF endpoint drift/timeouts** — connector normalizes missing fields to nulls, retries once, logs pull health; never crashes the pipeline (Task 2 tests).
2. **LLM returns malformed JSON or hallucinated evidence** — zod retry once, then fail soft; fabricated quotes/evidenceIds never displayed (Tasks 4–5 tests).
3. **Duplicate jobs across keyword pulls** — upsert by `uuid`, statuses never reset (Task 2 test).
4. **Misleading statistics on tiny samples** — every rate carries `n`; `n<10` warnings (Tasks 6, 8, 10 tests).
5. **Unanalyzed/pending states rendered as zeros** — explicit "Analyzing…" and null-score handling (Task 5 step 3 manual + Task 11 audit).
6. **Resume page overflow/underfill** — estimate, one auto-retry, non-blocking visible warnings (Task 9 tests).

## Self-review notes (resolved during planning)

- Original spec's weekly report (7) and monthly review (8) merge into one on-demand `/review` page — the data is the same funnel; scheduling adds infra for no v0 value.
- Tailoring "layout of the resume (full pages only)" → solved by fixed template + page-fill warnings, not a layout engine.
- OpenCode Go chat path and model list verified only at plan time; each is re-verified at build time inside Tasks 4 — if either moved, the plan's assumption breaks there, not later.
