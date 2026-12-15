import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { callLLM, checkLocalLLM, LLMError } from "../src/lib/llm";

const schema = z.object({ answer: z.string() });
const response = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

function setEndpoint() {
  vi.stubEnv("LLM_BASE_URL", "http://127.0.0.1:8000/v1");
  vi.stubEnv("LLM_MODEL", "Qwen4-35B-A3B");
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("local LLM helper", () => {
  it("parses and validates a JSON completion", async () => {
    setEndpoint();
    const fetchMock = vi.fn().mockResolvedValue(response({ choices: [{ message: { content: '{"answer":"matched"}' } }] }));
    vi.stubGlobal("fetch", fetchMock);
    const expectedSchema = z.toJSONSchema(schema);
    delete expectedSchema.$schema;

    await expect(callLLM({ system: "Analyze.", user: "Input.", schema })).resolves.toEqual({ answer: "matched" });
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:8000/v1/chat/completions", expect.objectContaining({ method: "POST" }));
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toMatchObject({
      model: "Qwen4-35B-A3B",
      temperature: 0.1,
      response_format: {
        type: "json_schema",
        json_schema: { name: "hanta_response", strict: true, schema: expectedSchema },
      },
    });
  });

  it("uses an explicit temperature override when supplied", async () => {
    setEndpoint();
    const fetchMock = vi.fn().mockResolvedValue(response({ choices: [{ message: { content: '{"answer":"stable"}' } }] }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(callLLM({ system: "Analyze.", user: "Input.", schema, temperature: 0 } as never))
      .resolves.toEqual({ answer: "stable" });

    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body)).temperature).toBe(0);
  });

  it("falls back to JSON object mode when the endpoint rejects JSON Schema", async () => {
    setEndpoint();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ error: { message: "json_schema response_format is unsupported" } }, 400))
      .mockResolvedValueOnce(response({ choices: [{ message: { content: '{"answer":"json-object"}' } }] }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(callLLM({ system: "Analyze.", user: "Input.", schema })).resolves.toEqual({ answer: "json-object" });
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body)).response_format.type).toBe("json_schema");
    expect(JSON.parse(String(fetchMock.mock.calls[1][1].body)).response_format).toEqual({ type: "json_object" });
  });

  it("retries malformed output once with the validation error", async () => {
    setEndpoint();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ choices: [{ message: { content: "not json" } }] }))
      .mockResolvedValueOnce(response({ choices: [{ message: { content: '{"answer":"fixed"}' } }] }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(callLLM({ system: "Analyze.", user: "Input.", schema })).resolves.toEqual({ answer: "fixed" });
    expect(JSON.parse(String(fetchMock.mock.calls[1][1].body)).messages[1].content).toContain("previous response");
  });

  it("throws LLMError after two invalid responses", async () => {
    setEndpoint();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({ choices: [{ message: { content: "not json" } }] })));

    await expect(callLLM({ system: "Analyze.", user: "Input.", schema })).rejects.toBeInstanceOf(LLMError);
  });

  it("logs schema paths after both failures without logging model output", async () => {
    setEndpoint();
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(response({
      choices: [{ message: { content: '{"unexpected":"private model output"}' } }],
    })));
    const diagnostic = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", fetchMock);

    await expect(callLLM({ system: "Analyze.", user: "Input.", schema }))
      .rejects.toThrow("Local model returned invalid JSON or data that did not match the expected schema.");

    expect(diagnostic).toHaveBeenCalledWith("Local model response validation failed:", JSON.stringify([
      { attempt: 1, type: "schema", issues: [{ path: ["answer"], code: "invalid_type" }] },
      { attempt: 2, type: "schema", issues: [{ path: ["answer"], code: "invalid_type" }] },
    ], null, 2));
    expect(JSON.stringify(diagnostic.mock.calls)).not.toContain("private model output");
    diagnostic.mockRestore();
  });

  it("identifies malformed JSON in sanitized diagnostics", async () => {
    setEndpoint();
    const diagnostic = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => Promise.resolve(response({ choices: [{ message: { content: "not json" } }] }))));

    await expect(callLLM({ system: "Analyze.", user: "Input.", schema })).rejects.toBeInstanceOf(LLMError);

    expect(diagnostic).toHaveBeenCalledWith("Local model response validation failed:", JSON.stringify([
      { attempt: 1, type: "json" },
      { attempt: 2, type: "json" },
    ], null, 2));
    expect(JSON.stringify(diagnostic.mock.calls)).not.toContain("not json");
    diagnostic.mockRestore();
  });

  it("logs an endpoint warning when JSON Schema enforcement is downgraded", async () => {
    setEndpoint();
    const fetchMock = vi.fn().mockResolvedValue(response(
      { choices: [{ message: { content: '{"answer":"matched"}' } }] },
      200,
      { warning: '299 oMLX "JSON Schema was not enforced"' },
    ));
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", fetchMock);

    await expect(callLLM({ system: "Analyze.", user: "Input.", schema })).resolves.toEqual({ answer: "matched" });

    expect(warning).toHaveBeenCalledWith("Local model endpoint warning for JSON Schema:", '299 oMLX "JSON Schema was not enforced"');
    warning.mockRestore();
  });

  it("falls back to prompt-only JSON when the endpoint rejects both structured formats", async () => {
    setEndpoint();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ error: { message: "json_schema response_format is not supported" } }, 400))
      .mockResolvedValueOnce(response({ error: { message: "json_object response_format is not supported" } }, 400))
      .mockResolvedValueOnce(response({ choices: [{ message: { content: '{"answer":"prompt-only"}' } }] }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(callLLM({ system: "Analyze.", user: "Input.", schema })).resolves.toEqual({ answer: "prompt-only" });
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body)).response_format.type).toBe("json_schema");
    expect(JSON.parse(String(fetchMock.mock.calls[1][1].body)).response_format).toEqual({ type: "json_object" });
    expect(JSON.parse(String(fetchMock.mock.calls[2][1].body))).not.toHaveProperty("response_format");
  });

  it("rejects missing or invalid endpoint configuration before fetching", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(callLLM({ system: "Analyze.", user: "Input.", schema })).rejects.toBeInstanceOf(LLMError);
    vi.stubEnv("LLM_BASE_URL", "file:///tmp/not-an-api");
    await expect(callLLM({ system: "Analyze.", user: "Input.", schema })).rejects.toBeInstanceOf(LLMError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("checks the configured model through the local models endpoint", async () => {
    setEndpoint();
    const fetchMock = vi.fn().mockResolvedValue(response({ data: [{ id: "Qwen4-35B-A3B" }] }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(checkLocalLLM()).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:8000/v1/models", expect.objectContaining({ signal: expect.any(AbortSignal) }));
  });
});
