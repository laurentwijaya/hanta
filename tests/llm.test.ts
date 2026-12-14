import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { callLLM, checkLocalLLM, LLMError } from "../src/lib/llm";

const schema = z.object({ answer: z.string() });
const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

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

    await expect(callLLM({ system: "Analyze.", user: "Input.", schema })).resolves.toEqual({ answer: "matched" });
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:8000/v1/chat/completions", expect.objectContaining({ method: "POST" }));
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toMatchObject({
      model: "Qwen4-35B-A3B",
      temperature: 0.1,
      response_format: { type: "json_object" },
    });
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

  it("falls back to prompt-only JSON when the endpoint rejects response_format", async () => {
    setEndpoint();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ error: { message: "response_format is not supported" } }, 400))
      .mockResolvedValueOnce(response({ choices: [{ message: { content: '{"answer":"prompt-only"}' } }] }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(callLLM({ system: "Analyze.", user: "Input.", schema })).resolves.toEqual({ answer: "prompt-only" });
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toHaveProperty("response_format");
    expect(JSON.parse(String(fetchMock.mock.calls[1][1].body))).not.toHaveProperty("response_format");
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
