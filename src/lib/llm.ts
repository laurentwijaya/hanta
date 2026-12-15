import { z } from "zod";

export class LLMError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "LLMError";
  }
}

const requestTimeoutMs = 120_000;

type LLMOptions<T> = {
  system: string;
  user: string;
  schema: z.ZodType<T>;
  maxTokens?: number;
  temperature?: number;
};

function config(): { baseUrl: string; model: string } {
  const rawBaseUrl = process.env.LLM_BASE_URL?.trim();
  if (!rawBaseUrl) throw new LLMError("Set LLM_BASE_URL to the local oMLX/Strata OpenAI-compatible endpoint.");

  let url: URL;
  try {
    url = new URL(rawBaseUrl);
  } catch (error) {
    throw new LLMError("LLM_BASE_URL must be a valid HTTP(S) URL.", { cause: error });
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new LLMError("LLM_BASE_URL must use HTTP or HTTPS.");
  }

  return {
    baseUrl: rawBaseUrl.replace(/\/+$/, ""),
    model: process.env.LLM_MODEL?.trim() || "Qwen4-35B-A3B",
  };
}

function isModelList(value: unknown): string[] {
  if (typeof value !== "object" || value === null) return [];
  const payload = value as { data?: unknown; models?: unknown };
  const list = Array.isArray(payload.data) ? payload.data : Array.isArray(payload.models) ? payload.models : [];
  return list.flatMap((item) => {
    if (typeof item !== "object" || item === null) return [];
    const model = item as { id?: unknown; name?: unknown };
    const id = typeof model.id === "string" ? model.id : model.name;
    return typeof id === "string" ? [id] : [];
  });
}

export async function checkLocalLLM(): Promise<void> {
  const { baseUrl, model } = config();
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/models`, { signal: AbortSignal.timeout(requestTimeoutMs) });
  } catch (error) {
    throw new LLMError("Could not reach the configured local model endpoint.", { cause: error });
  }
  if (!response.ok) throw new LLMError(`Local model endpoint returned HTTP ${response.status} for /models.`);

  let available: string[];
  try {
    available = isModelList(await response.json());
  } catch (error) {
    throw new LLMError("Local model endpoint returned an invalid /models response.", { cause: error });
  }
  if (!available.includes(model)) throw new LLMError(`Model "${model}" is not served by the configured local endpoint.`);
}

type ChatResponse = { choices?: Array<{ message?: { content?: unknown } }> };

function rejectsStructuredOutput(message: string): boolean {
  return /response_format|json_schema|json_object/i.test(message) && /unsupported|not supported|unknown|unrecognized|invalid/i.test(message);
}

function validationDiagnostic(error: unknown, attempt: number) {
  if (error instanceof z.ZodError) {
    return {
      attempt,
      type: "schema",
      issues: error.issues.map(({ path, code }) => ({ path, code })),
    };
  }
  if (error instanceof SyntaxError) return { attempt, type: "json" };
  return { attempt, type: "response", message: error instanceof Error ? error.message : "Unknown response error." };
}

export async function callLLM<T>({ system, user, schema, maxTokens, temperature = 0.1 }: LLMOptions<T>): Promise<T> {
  const { baseUrl, model } = config();
  const jsonSchema = z.toJSONSchema(schema);
  delete jsonSchema.$schema;
  let userMessage = user;
  let responseFormatMode: "schema" | "json_object" | "prompt" = "schema";
  const failures = [];

  for (let attempt = 0; attempt < 2; attempt += 1) {
    let response: Response;
    while (true) {
      const body: Record<string, unknown> = {
        model,
        temperature,
        messages: [
          { role: "system", content: `${system}\nReturn only one valid JSON object. Do not use Markdown fences.` },
          { role: "user", content: userMessage },
        ],
      };
      if (responseFormatMode === "schema") {
        body.response_format = {
          type: "json_schema",
          json_schema: { name: "hanta_response", strict: true, schema: jsonSchema },
        };
      } else if (responseFormatMode === "json_object") {
        body.response_format = { type: "json_object" };
      }
      if (maxTokens !== undefined) body.max_tokens = maxTokens;

      try {
        response = await fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(requestTimeoutMs),
        });
      } catch (error) {
        throw new LLMError("Could not reach the configured local model endpoint.", { cause: error });
      }

      if ((response.status === 400 || response.status === 422) && responseFormatMode !== "prompt") {
        const errorBody = await response.text().catch(() => "");
        if (rejectsStructuredOutput(errorBody)) {
          responseFormatMode = responseFormatMode === "schema" ? "json_object" : "prompt";
          continue;
        }
        throw new LLMError(`Local model endpoint returned HTTP ${response.status}.`);
      }
      if (!response.ok) throw new LLMError(`Local model endpoint returned HTTP ${response.status}.`);
      if (responseFormatMode === "schema") {
        const warning = response.headers.get("warning");
        if (warning) console.warn("Local model endpoint warning for JSON Schema:", warning);
      }
      break;
    }

    try {
      const completion = (await response.json()) as ChatResponse;
      const content = completion.choices?.[0]?.message?.content;
      if (typeof content !== "string") throw new Error("Completion did not contain text content.");
      return schema.parse(JSON.parse(content));
    } catch (error) {
      failures.push(validationDiagnostic(error, attempt + 1));
      if (attempt === 1) {
        console.error("Local model response validation failed:", JSON.stringify(failures, null, 2));
        throw new LLMError("Local model returned invalid JSON or data that did not match the expected schema.", { cause: error });
      }
      userMessage = `${user}\n\nThe previous response failed validation. Return a corrected JSON object. Validation error: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  throw new LLMError("Local model request failed.");
}
