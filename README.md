# Hanta

Hanta is a local, single-user job-hunt assistant for Singapore postings. It helps turn a scattered search into a repeatable loop: build a profile, pull roles from MyCareersFuture (MCF), review evidence-backed fit, understand recurring requirements, tailor a resume, track applications, and review progress.

The v0 also serves as a portfolio project: matching decisions are visible, AI claims point back to profile evidence, and small samples are labeled as such.

## Quickstart

Requirements: Node.js 20+ and a local Qwen 4 35B-A3B server exposed through oMLX or Strata's OpenAI-compatible API.

1. Copy `.env.example` to `.env.local`.
2. Set `LLM_BASE_URL` to the local server's OpenAI-compatible base URL and `LLM_MODEL` to the model identifier exposed by that server. The helper defaults the model name to `Qwen4-35B-A3B` if `LLM_MODEL` is omitted.
3. Start the model server, then run:

   ```sh
   npm i
   npm run dev
   ```

4. Open <http://localhost:3000>, create a profile, and pull jobs from the Jobs page. The development and production commands bind to `127.0.0.1`, so Hanta is only reachable from this machine.

To walk through the product without making MCF requests, seed the fictional dataset:

```sh
npm run seed:demo
```

The app shows a persistent “Demo data” banner while the seed is active. Clear its rows with:

```sh
npm run seed:demo -- --clear
```

If the database contains real data, seeding refuses by default. `npm run seed:demo -- --force` first backs up the current database under `data/`, then replaces its contents with the demo dataset. Never commit `.env.local` or `data/`.

The demo seed includes a fictional profile, at least 20 fictional jobs, one pre-analyzed job, six applications across stages, and three role suggestions (two accepted, one pending). Clearing removes only demo rows and settings; an edited profile and real jobs are kept.

## How matching works

### Prescore

The jobs list uses a free skill-overlap prescore to sort pulled jobs:

```text
100 × |profile skills ∩ job skills| / max(1, number of job skills)
```

Both skill lists are trimmed, lowercased, and deduplicated. Editing matching skills or experience/project evidence recalculates existing prescores and invalidates derived analyses so old citations cannot be mistaken for matches against changed evidence. The list shows the overlap count beside the percentage; this is a quick ordering aid, not the final fit score.

### Evidence-backed analysis

When you choose **Save & analyze**, Hanta ensures the full job description is available, then asks the configured Qwen model to extract must-have, preferred, and responsibility requirements. Each requirement is labeled `supported`, `transferable`, `unclear`, or `gap` against your stored skills and experience/project evidence.

The score weights must-haves at 3 and preferred requirements at 1; responsibilities are shown but unweighted. Labels contribute `supported=1.0`, `transferable=0.6`, `unclear=0.3`, and `gap=0`. The page shows the requirement table and the weighted score breakdown together. A missing set of weighted requirements produces no score, not a zero.

Every profile evidence bullet has a stable ID. A model-generated experience claim cites the bullet IDs it used, and Hanta displays the original text beside the claim. An ID makes the claim traceable; it does not prove that the model paraphrased it faithfully, so review the source text. MCF quotes are checked against the stored plain-text posting; fabricated or mismatched quotes are not shown. The prompt tells the model to use `unclear` rather than guess, and `unclear` is a valid displayed label.

Model responses are validated with Zod. Invalid JSON or schema-mismatched output gets one retry with the validation error appended; if that also fails, the request fails visibly instead of using a partial result.

### Insights, suggestions, and review

Skill demand is aggregated from analyzed saved jobs by matching normalized MCF skill names against extracted must-have/preferred requirement text. The priority is `3 × must-have job count + preferred job count`. The top 10 skills are shown with counts and the number of analyzed jobs; fewer than 10 jobs is labeled too small for trends. This is your selected sample, not a market-wide ranking.

Role suggestions use your profile skills and evidence, target titles, and the 30 most recent pulled job titles. Each suggestion must cite valid profile evidence IDs; each generation stores up to five pending suggestions. Accepting a suggestion adds its title to your pull keywords; dismissing it changes only the suggestion's status. Suggestions are hypotheses from your own search, not market claims.

The overview suggests the next useful step: create a profile, pull jobs, review new jobs, analyze saved jobs, or open the review. Application stages start at `applied` and move forward through `screening`, `interview`, and `offer`; `rejected` and `withdrawn` are terminal, and stages cannot move backward.

The review page combines deterministic application/skill metrics with a short model-generated narrative. Rates show their sample size `n`, and samples under 10 are labeled too few for trends. A narrative observation that cites a number not present in the supplied metrics is suppressed. The response metric is `(interview + rejected) / all applications`; median days to interview also shows its sample size and warning.

### Tailored resume

A tailored resume uses only profile evidence bullets and exact profile skills. Generated bullets and summary claims carry stable source IDs; items with unknown or missing citations are dropped, and matched profile evidence fills sections the model omits. Hanta uses one fixed, single-column ATS-friendly template with no template picker or cover letters. A character-count estimate warns when the draft likely exceeds two pages or leaves a thin second page; warnings do not block printing. The resume opens in the current tab, and screen-only metadata and source evidence are hidden when printed.

## Scope and design decisions

Hanta v0 is local and single-user. It has no accounts or authentication, telemetry, cloud deployment, email or calendar integration, auto-apply, cover letters, multiple resume templates, dark mode, i18n, streaming LLM UI, scheduled or background pulls, or MCF data export. MCF is the only job source in v0; LinkedIn is intentionally not supported.

The interface is light-mode only and flat, with no gradients or shadows. It uses accessible text contrast, a visible focus ring, reduced-motion support, a system font stack, and no third-party fonts or page assets.

## Data and AI flow

- Hanta stores the profile, jobs, analyses, suggestions, applications, pulls, and settings in local SQLite at `data/hanta.db`. Existing databases are migrated in place when columns are added.
- Mutating API requests are rejected when they come from another origin.
- MCF search and detail requests go directly from your machine/IP to MCF with the `mcf-client: jobseeker` header. Only search and job-detail endpoints are used. Requests are paced at least one second apart and retried once on server or network failure. Each user-triggered pull uses at most three selected keywords and one search page per keyword, filters postings by the 7-day default window, and never resets an existing job's status.
- MCF search results may omit or truncate descriptions. Hanta treats them as previews and fetches/caches the authoritative detail the first time a user opens or analyzes a job. Stored description HTML is converted to plain text before display, prompts, or evidence checks; raw HTML is never rendered.
- Profile and job prompts go to `LLM_BASE_URL`, which should point to the local oMLX/Strata server configured in `.env.local`. Hanta sends only the skills and evidence needed for a task, not profile contact details or the free-text profile summary, and has no remote-model fallback. If you configure an off-device endpoint, prompt content goes to that host.
- Requests prefer strict JSON Schema output and fall back to JSON-object or prompt-only modes if the endpoint rejects structured output. All responses are validated with Zod.

## Legality and limits

MCF's JSON endpoint is undocumented and may change. MCF's Terms of Use restrict reproducing or exploiting site content. This is a personal local prototype: **do not deploy it publicly or republish MCF data without confirming permission from SWDA or licensing a feed**. LinkedIn is intentionally not supported; its terms prohibit scraping.

Qwen output is schema-validated and citations are checked, but semantic fidelity still needs human review. MCF skill tags can be incomplete, prescores only compare listed skills, and job-market insights remain limited to the jobs you pulled and chose to analyze. Small samples are not market trends.

## Roadmap

Hosted beta (auth and an explicit BYO-key/privacy decision), additional permitted job sources, and scheduled pulls are separate follow-on work. v0 remains local and user-triggered.

## Checks

```sh
npm test
npm run build
```

For a one-off live MCF pull smoke test, run `MCF_LIVE_SMOKE=1 npx vitest run tests/pull.live.test.ts`. It creates an isolated temporary database and calls MCF once.
