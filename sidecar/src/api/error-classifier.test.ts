import { describe, test, expect } from "@jest/globals";
import { classifyApiError, isMaxTokensStop } from "./error-classifier.js";
import { ApiCallError } from "./provider.js";
import type { ProviderName } from "./types.js";

function makeError(
  status: number,
  message: string,
  type?: string,
  raw?: any
): ApiCallError {
  return new ApiCallError(status, { status, message, type, raw });
}

describe("Error classifier", () => {
  describe("429 classification", () => {
    test("Anthropic RPM rate limit → paused_ratelimit", () => {
      const err = makeError(429, "Rate limit exceeded", "rate_limit_error");
      const action = classifyApiError("anthropic", err);
      expect(action).toEqual({ type: "pause", status: "paused_ratelimit" });
    });

    test("Anthropic daily limit → paused_ratelimit_daily", () => {
      const err = makeError(
        429,
        "Daily rate limit exceeded",
        "rate_limit_error"
      );
      const action = classifyApiError("anthropic", err);
      expect(action).toEqual({
        type: "pause",
        status: "paused_ratelimit_daily",
      });
    });

    test("DeepSeek rate limit → paused_ratelimit", () => {
      const err = makeError(
        429,
        "rate limit reached",
        "rate_limit_exceeded"
      );
      const action = classifyApiError("deepseek", err);
      expect(action).toEqual({ type: "pause", status: "paused_ratelimit" });
    });

    test("DeepSeek daily quota → paused_ratelimit_daily", () => {
      const err = makeError(429, "daily quota exceeded");
      const action = classifyApiError("deepseek", err);
      expect(action).toEqual({
        type: "pause",
        status: "paused_ratelimit_daily",
      });
    });

    test("Qwen throttling → paused_ratelimit", () => {
      const err = makeError(429, "Request rate too high", undefined, {
        error: { code: "Throttling" },
      });
      const action = classifyApiError("qwen", err);
      expect(action).toEqual({ type: "pause", status: "paused_ratelimit" });
    });

    test("Qwen daily limit → paused_ratelimit_daily", () => {
      const err = makeError(429, "Daily limit", undefined, {
        error: { code: "DailyLimitExceeded" },
      });
      const action = classifyApiError("qwen", err);
      expect(action).toEqual({
        type: "pause",
        status: "paused_ratelimit_daily",
      });
    });

    test("Kimi rate limit → paused_ratelimit", () => {
      const err = makeError(
        429,
        "rate limit exceeded",
        "rate_limit_exceeded"
      );
      const action = classifyApiError("kimi", err);
      expect(action).toEqual({ type: "pause", status: "paused_ratelimit" });
    });

    test("Unknown 429 → conservative paused_ratelimit_daily", () => {
      const err = makeError(429, "Something went wrong");
      const action = classifyApiError("anthropic", err);
      // "Something went wrong" doesn't match RPM pattern, falls through to conservative
      // Actually for Anthropic, if errorType is not "rate_limit_error", it goes to conservative
      expect(action.type).toBe("pause");
      expect((action as any).status).toBe("paused_ratelimit_daily");
    });
  });

  describe("401 classification", () => {
    test("Anthropic 401 → paused_auth", () => {
      const err = makeError(401, "Invalid API key", "authentication_error");
      const action = classifyApiError("anthropic", err);
      expect(action).toEqual({ type: "pause", status: "paused_auth" });
    });

    test("DeepSeek 401 → paused_auth", () => {
      const err = makeError(401, "Unauthorized");
      const action = classifyApiError("deepseek", err);
      expect(action).toEqual({ type: "pause", status: "paused_auth" });
    });

    test("Any provider 401 → paused_auth", () => {
      const providers: ProviderName[] = [
        "anthropic",
        "deepseek",
        "qwen",
        "kimi",
      ];
      for (const p of providers) {
        const err = makeError(401, "auth failed");
        expect(classifyApiError(p, err)).toEqual({
          type: "pause",
          status: "paused_auth",
        });
      }
    });
  });

  describe("400 classification", () => {
    test("400 with billing message → paused_auth", () => {
      const err = makeError(400, "insufficient balance");
      const action = classifyApiError("anthropic", err);
      expect(action).toEqual({ type: "pause", status: "paused_auth" });
    });

    test("400 with 欠费 → paused_auth", () => {
      const err = makeError(400, "账户欠费");
      const action = classifyApiError("qwen", err);
      expect(action).toEqual({ type: "pause", status: "paused_auth" });
    });

    test("Anthropic 400 invalid_request → retry", () => {
      const err = makeError(
        400,
        "Bad request",
        "invalid_request_error"
      );
      const action = classifyApiError("anthropic", err);
      expect(action).toEqual({ type: "retry" });
    });

    test("Unknown 400 → conservative paused_auth", () => {
      const err = makeError(400, "Unknown error");
      const action = classifyApiError("deepseek", err);
      expect(action).toEqual({ type: "pause", status: "paused_auth" });
    });
  });

  describe("Other HTTP errors", () => {
    test("500 → retry", () => {
      const err = makeError(500, "Internal server error");
      const action = classifyApiError("anthropic", err);
      expect(action).toEqual({ type: "retry" });
    });

    test("502 → retry", () => {
      const err = makeError(502, "Bad gateway");
      const action = classifyApiError("deepseek", err);
      expect(action).toEqual({ type: "retry" });
    });

    test("503 → retry", () => {
      const err = makeError(503, "Service unavailable");
      const action = classifyApiError("qwen", err);
      expect(action).toEqual({ type: "retry" });
    });

    test("408 timeout → retry", () => {
      const err = makeError(408, "Request timeout");
      const action = classifyApiError("kimi", err);
      expect(action).toEqual({ type: "retry" });
    });
  });
});

describe("isMaxTokensStop", () => {
  test("max_tokens returns true", () => {
    expect(isMaxTokensStop("max_tokens")).toBe(true);
  });

  test("end_turn returns false", () => {
    expect(isMaxTokensStop("end_turn")).toBe(false);
  });

  test("null returns false", () => {
    expect(isMaxTokensStop(null)).toBe(false);
  });
});
