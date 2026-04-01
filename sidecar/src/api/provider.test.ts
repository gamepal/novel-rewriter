import { describe, test, expect } from "@jest/globals";
import { callProvider, normalizeStopReason, ApiCallError } from "./provider.js";
import { PROVIDERS } from "./types.js";
import type { ProviderName, CompletionRequest } from "./types.js";

// Mock fetch implementation
function createMockFetch(responseData: any, status = 200) {
  return async (_url: string, _init?: any): Promise<Response> => {
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => responseData,
      headers: new Headers(),
    } as Response;
  };
}

function createMockFetchCapture() {
  let capturedUrl = "";
  let capturedInit: any = null;

  const fetch = async (url: string, init?: any): Promise<Response> => {
    capturedUrl = url;
    capturedInit = init;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { content: "response" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 100, completion_tokens: 200 },
        model: "deepseek-chat",
      }),
      headers: new Headers(),
    } as Response;
  };

  return { fetch, getUrl: () => capturedUrl, getInit: () => capturedInit };
}

const sampleRequest: CompletionRequest = {
  model: "deepseek-chat",
  messages: [{ role: "user", content: "改写这段话" }],
  maxTokens: 8192,
  system: "你是一个专业的小说精修编辑",
};

describe("Provider types", () => {
  test("only 3 providers are defined (no Anthropic)", () => {
    const keys = Object.keys(PROVIDERS);
    expect(keys).toEqual(["deepseek", "qwen", "kimi"]);
    expect(keys).not.toContain("anthropic");
  });

  test("all providers have baseUrl and models", () => {
    for (const p of Object.values(PROVIDERS)) {
      expect(p.baseUrl).toBeTruthy();
      expect(p.models.length).toBeGreaterThan(0);
    }
  });

  test("no provider has useAnthropicFormat field", () => {
    for (const p of Object.values(PROVIDERS)) {
      expect((p as any).useAnthropicFormat).toBeUndefined();
    }
  });
});

describe("callProvider - OpenAI format", () => {
  test("sends correct URL and headers for DeepSeek", async () => {
    const { fetch, getUrl, getInit } = createMockFetchCapture();
    await callProvider("deepseek", "sk-ds-key", sampleRequest, fetch as any);

    expect(getUrl()).toBe("https://api.deepseek.com/chat/completions");
    const headers = getInit().headers;
    expect(headers["Authorization"]).toBe("Bearer sk-ds-key");
    expect(headers["x-api-key"]).toBeUndefined();
  });

  test("builds OpenAI body with system message", async () => {
    const { fetch, getInit } = createMockFetchCapture();
    await callProvider("deepseek", "key", sampleRequest, fetch as any);

    const body = JSON.parse(getInit().body);
    expect(body.messages[0].role).toBe("system");
    expect(body.messages[0].content).toBe("你是一个专业的小说精修编辑");
    expect(body.max_tokens).toBe(8192);
    // No cache_control in OpenAI format
    expect(body.system).toBeUndefined();
  });

  test("includes assistant prefill", async () => {
    const { fetch, getInit } = createMockFetchCapture();
    await callProvider(
      "deepseek",
      "key",
      { ...sampleRequest, assistantPrefill: "\u3000\u3000" },
      fetch as any
    );

    const body = JSON.parse(getInit().body);
    const lastMsg = body.messages[body.messages.length - 1];
    expect(lastMsg.role).toBe("assistant");
    expect(lastMsg.content).toBe("\u3000\u3000");
  });

  test("parses OpenAI response", async () => {
    const mockFetch = createMockFetch({
      choices: [
        { message: { content: "改写后内容" }, finish_reason: "stop" },
      ],
      usage: { prompt_tokens: 300, completion_tokens: 800 },
      model: "deepseek-chat",
    });

    const response = await callProvider(
      "deepseek",
      "key",
      sampleRequest,
      mockFetch as any
    );

    expect(response.content).toBe("改写后内容");
    expect(response.stopReason).toBe("stop");
    expect(response.promptTokens).toBe(300);
    expect(response.completionTokens).toBe(800);
  });

  test("Qwen uses correct base URL", async () => {
    const { fetch, getUrl } = createMockFetchCapture();
    await callProvider("qwen", "key", {
      ...sampleRequest,
      model: "qwen-max",
    }, fetch as any);

    expect(getUrl()).toContain("dashscope.aliyuncs.com");
  });

  test("Kimi uses correct base URL", async () => {
    const { fetch, getUrl } = createMockFetchCapture();
    await callProvider("kimi", "key", {
      ...sampleRequest,
      model: "moonshot-v1-32k",
    }, fetch as any);

    expect(getUrl()).toContain("api.moonshot.ai");
  });
});

describe("callProvider - error handling", () => {
  test("throws ApiCallError on HTTP error", async () => {
    const mockFetch = createMockFetch(
      { error: { message: "rate limit exceeded", type: "rate_limit_error" } },
      429
    );

    await expect(
      callProvider("deepseek", "key", sampleRequest, mockFetch as any)
    ).rejects.toThrow(ApiCallError);

    try {
      await callProvider("deepseek", "key", sampleRequest, mockFetch as any);
    } catch (e) {
      expect(e).toBeInstanceOf(ApiCallError);
      const err = e as ApiCallError;
      expect(err.status).toBe(429);
      expect(err.apiError.message).toBe("rate limit exceeded");
    }
  });

  test("throws on unknown provider", async () => {
    await expect(
      callProvider("unknown" as ProviderName, "key", sampleRequest)
    ).rejects.toThrow("Unknown provider");
  });
});

describe("normalizeStopReason", () => {
  test("OpenAI 'stop' → 'end_turn'", () => {
    expect(normalizeStopReason("deepseek", "stop")).toBe("end_turn");
    expect(normalizeStopReason("qwen", "stop")).toBe("end_turn");
    expect(normalizeStopReason("kimi", "stop")).toBe("end_turn");
  });

  test("OpenAI 'length' → 'max_tokens'", () => {
    expect(normalizeStopReason("deepseek", "length")).toBe("max_tokens");
  });

  test("null returns null", () => {
    expect(normalizeStopReason("deepseek", null)).toBeNull();
    expect(normalizeStopReason("qwen", null)).toBeNull();
  });
});
