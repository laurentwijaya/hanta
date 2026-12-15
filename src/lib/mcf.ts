export type McfRawResult = {
  uuid?: string;
  title?: string;
  postedCompany?: { name?: string | null } | null;
  hiringCompany?: { name?: string | null } | null;
  salary?: { minimum?: number | null; maximum?: number | null; type?: { salaryType?: string | null } | null } | null;
  employmentTypes?: Array<{ employmentType?: string | null }> | null;
  positionLevels?: Array<{ position?: string | null }> | null;
  categories?: Array<{ category?: string | null }> | null;
  skills?: Array<{ skill?: string | null }> | null;
  description?: string | null;
  address?: { districts?: Array<{ location?: string | null }> | null } | null;
  metadata?: {
    newPostingDate?: string | null;
    expiryDate?: string | null;
    jobDetailsUrl?: string | null;
  } | null;
};

export type McfRawJob = McfRawResult;

export type NormalizedJob = {
  uuid: string;
  title: string;
  company: string | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_type: string | null;
  employment_types: string[];
  position_level: string | null;
  categories: string[];
  skills: string[];
  description_html: string | null;
  posted_at: string | null;
  expires_at: string | null;
  url: string | null;
  district: string | null;
};

const baseUrl = "https://api.mycareersfuture.gov.sg/v2";
const requestTimeoutMs = 15_000;
let lastRequestAt = 0;
let requestQueue: Promise<void> = Promise.resolve();

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function fetchWithRetry(url: string, init: RequestInit): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const wait = 1000 - (Date.now() - lastRequestAt);
    if (wait > 0) await delay(wait);
    lastRequestAt = Date.now();

    try {
      const response = await fetch(url, { ...init, signal: AbortSignal.timeout(requestTimeoutMs) });
      if (response.status >= 500 && attempt === 0) continue;
      if (!response.ok) throw new Error(`MCF request failed with HTTP ${response.status}`);
      return response;
    } catch (error) {
      lastError = error;
      if (attempt === 1 || (error instanceof Error && error.message.startsWith("MCF request failed with HTTP 4"))) {
        throw error;
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error("MCF request failed.");
}

function throttledFetch(url: string, init: RequestInit): Promise<Response> {
  const request = requestQueue.then(() => fetchWithRetry(url, init));
  requestQueue = request.then(() => undefined, () => undefined);
  return request;
}

export async function searchJobs(kw: string, page: number, employmentTypes: string[] = []): Promise<McfRawResult[]> {
  const body: Record<string, unknown> = { sessionId: "", search: kw, sortBy: ["new_posting_date"] };
  if (employmentTypes.length > 0) body.employmentTypes = employmentTypes;
  const response = await throttledFetch(`${baseUrl}/search?limit=100&page=${page}`, {
    method: "POST",
    headers: { "content-type": "application/json", "mcf-client": "jobseeker" },
    body: JSON.stringify(body),
  });
  const payload: unknown = await response.json();
  if (typeof payload !== "object" || payload === null || !Array.isArray((payload as { results?: unknown }).results)) {
    throw new Error("MCF search response is missing a results array.");
  }
  return (payload as { results: McfRawResult[] }).results;
}

export async function fetchJobDetail(uuid: string): Promise<McfRawJob> {
  const response = await throttledFetch(`${baseUrl}/jobs/${encodeURIComponent(uuid)}`, {
    headers: { "mcf-client": "jobseeker" },
  });
  return (await response.json()) as McfRawJob;
}

function optionalNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function stringList<T>(items: Array<T> | null | undefined, select: (item: T) => unknown): string[] {
  return (items ?? [])
    .map(select)
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .map((value) => value.trim());
}

export function normalizeJob(raw: McfRawResult): NormalizedJob {
  return {
    uuid: raw.uuid ?? "",
    title: raw.title ?? "",
    company: raw.postedCompany?.name?.trim() || raw.hiringCompany?.name?.trim() || null,
    salary_min: optionalNumber(raw.salary?.minimum),
    salary_max: optionalNumber(raw.salary?.maximum),
    salary_type: raw.salary?.type?.salaryType?.trim() || null,
    employment_types: stringList(raw.employmentTypes, (item) => item.employmentType),
    position_level: stringList(raw.positionLevels, (item) => item.position)[0] ?? null,
    categories: stringList(raw.categories, (item) => item.category),
    skills: stringList(raw.skills, (item) => item.skill),
    description_html: raw.description?.trim() || null,
    posted_at: raw.metadata?.newPostingDate ?? null,
    expires_at: raw.metadata?.expiryDate ?? null,
    url: raw.metadata?.jobDetailsUrl ?? null,
    district: raw.address?.districts?.[0]?.location ?? null,
  };
}
