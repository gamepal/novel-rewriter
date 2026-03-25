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
        content: [{ type: "text", text: "response" }],
        stop_reason: "end_turn",
        usage: { input_tokens: 100, output_tokens: 200 },
        model: "claude-sonnet-4-5",
      }),
      headers: new Headers(),
    } as Response;
  };

  return { fetch, getUrl: () => capturedUrl, getInit: () => capturedInit };
}

const sampleRequest: CompletionRequest = {
  model: "claude-sonnet-4-5",
  messages: [{ role: "user", content: "改写这段话" }],
  maxTokens: 8192,
  system: "你是一个专业的小说精修编辑",
};

describe("Provider types", () => {
  test("all 4 providers are defined", () => {
    expect(Object.keys(PROVIDERS)).toEqual(["anthropic", "deepseek", "qwen", "kimi"]);
  });

  test("Anthropic uses native format", () => {
    expect(PROVIDERS.anthropic.useAnthropicFormat).toBe(true);
  });

  test("DeepSeek/Qwen/Kimi use OpenAI format", () => {
    expect(PROVIDERS.deepseek.useAnthropicFormat).toBe(false);
    expect(PROVIDERS.qwen.useAnthropicFormat).toBe(false);
    expect(PROVIDERS.kimi.useAnthropicFormat).toBe(false);
  });

  test("all providers have baseUrl and models", () => {
    for (const p of Object.values(PROVIDERS)) {
      expect(p.baseUrl).toBeTruthy();
      expect(p.models.length).toBeGreaterThan(0);
    }
  });
});

describe("callProvider - Anthropic format", () => {
  test("sends correct URL and headers", async () => {
    const { fetch, getUrl, getInit } = createMockFetchCapture();
    await callProvider("anthropic", "sk-ant-key", sampleRequest, fetch as any);

    expect(getUrl()).toBe("https://api.anthropic.com/v1/messages");
    const headers = getInit().headers;
    expect(headers["x-api-key"]).toBe("sk-ant-key");
    expect(headers["anthropic-version"]).toBe("2023-06-01");
  });

  test("builds Anthropic body with system blocks", async () => {
    const { fetch, getInit } = createMockFetchCapture();
    await callProvider(
      "anthropic",
      "key",
      { ...sampleRequest, cacheControl: true },
      fetch as any
    );

    const body = JSON.parse(getInit().body);
    expect(body.system).toBeDefined();
    expect(body.system[0].text).toBe("你是一个专业的小说精修编辑");
    expect(body.system[0].cache_control).toEqual({ type: "ephemeral" });
    expect(body.max_tokens).toBe(8192);
  });

  test("includes assistant prefill", async () => {
    const { fetch, getInit } = createMockFetchCapture();
    await callProvider(
      "anthropic",
      "key",
      { ...sampleRequest, assistantPrefill: "\u3000\u3000" },
      fetch as any
    );

    const body = JSON.parse(getInit().body);
    const lastMsg = body.messages[body.messages.length - 1];
    expect(lastMsg.role).toBe("assistant");
    expect(lastMsg.content).toBe("\u3000\u3000");
  });

  test("parses Anthropic response", async () => {
    const mockFetch = createMockFetch({
      content: [{ type: "text", text: "改写后的内容" }],
      stop_reason: "end_turn",
      usage: { input_tokens: 500, output_tokens: 1000 },
      model: "claude-sonnet-4-5",
    });

    const response = await callProvider(
      "anthropic",
      "key",
      sampleRequest,
      mockFetch as any
    );

    expect(response.content).toBe("改写后的内容");
    expect(response.stopReason).toBe("end_turn");
    expect(response.promptTokens).toBe(500);
    expect(response.completionTokens).toBe(1000);
  });
});

describe("callProvider - OpenAI format", () => {
  test("sends correct URL and headers for DeepSeek", async () => {
    const { fetch, getUrl, getInit } = createMockFetchCapture();
    // Override the mock to return OpenAI format
    const openAiFetch = async (url: string, init: any) => {
      (fetch as any)(url, init);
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

    await callProvider("deepseek", "sk-ds-key", {
      ...sampleRequest,
      model: "deepseek-chat",
    }, openAiFetch as any);

    expect(getUrl()).toBe("https://api.deepseek.com/chat/completions");
    const headers = getInit().headers;
    expect(headers["Authorization"]).toBe("Bearer sk-ds-key");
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
      { ...sampleRequest, model: "deepseek-chat" },
      mockFetch as any
    );

    expect(response.content).toBe("改写后内容");
    expect(response.stopReason).toBe("stop");
    expect(response.promptTokens).toBe(300);
    expect(response.completionTokens).toBe(800);
  });

  test("Qwen uses correct base URL", async () => {
    const { fetch, getUrl } = createMockFetchCapture();
    const openAiFetch = async (url: string, init: any) => {
      (fetch as any)(url, init);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{ message: { content: "r" }, finish_reason: "stop" }],
          usage: { prompt_tokens: 0, completion_tokens: 0 },
        }),
        headers: new Headers(),
      } as Response;
    };

    await callProvider("qwen", "key", {
      ...sampleRequest,
      model: "qwen-max",
    }, openAiFetch as any);

    expect(getUrl()).toContain("dashscope.aliyuncs.com");
  });
});

describe("callProvider - error handling", () => {
  test("throws ApiCallError on HTTP error", async () => {
    const mockFetch = createMockFetch(
      { error: { message: "rate limit exceeded", type: "rate_limit_error" } },
      429
    );

    await expect(
      callProvider("anthropic", "key", sampleRequest, mockFetch as any)
    ).rejects.toThrow(ApiCallError);

    try {
      await callProvider("anthropic", "key", sampleRequest, mockFetch as any);
    } catch (e) {
      expect(e).toBeInstanceOf(ApiCallError);
      const err = e as ApiCallError;
      expect(err.status).toBe(429);
      expect(err.apiError.message).toBe("rate limit exceeded");
      expect(err.apiError.type).toBe("rate_limit_error");
    }
  });

  test("throws on unknown provider", async () => {
    await expect(
      callProvider("unknown" as ProviderName, "key", sampleRequest)
    ).rejects.toThrow("Unknown provider");
  });
});

describe("normalizeStopReason", () => {
  test("Anthropic reasons pass through", () => {
    expect(normalizeStopReason("anthropic", "end_turn")).toBe("end_turn");
    expect(normalizeStopReason("anthropic", "max_tokens")).toBe("max_tokens");
    expect(normalizeStopReason("anthropic", "stop_sequence")).toBe(
      "stop_sequence"
    );
  });

  test("OpenAI 'stop' → 'end_turn'", () => {
    expect(normalizeStopReason("deepseek", "stop")).toBe("end_turn");
    expect(normalizeStopReason("qwen", "stop")).toBe("end_turn");
    expect(normalizeStopReason("kimi", "stop")).toBe("end_turn");
  });

  test("OpenAI 'length' → 'max_tokens'", () => {
    expect(normalizeStopReason("deepseek", "length")).toBe("max_tokens");
  });

  test("null returns null", () => {
    expect(normalizeStopReason("anthropic", null)).toBeNull();
    expect(normalizeStopReason("deepseek", null)).toBeNull();
  });
});
