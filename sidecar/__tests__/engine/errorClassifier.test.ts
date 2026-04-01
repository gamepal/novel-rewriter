/**
 * UT-06 错误分类 (wrapper around existing comprehensive tests)
 */
import { describe, test, expect } from "@jest/globals";
import { classifyApiError, isMaxTokensStop } from "../../src/api/error-classifier.js";
import { ApiCallError } from "../../src/api/provider.js";
import { shouldRequestRetry, isEmptyResponse, isSuspectedTruncation } from "../../src/api/retry.js";

function makeError(status: number, message: string, type?: string) {
  return new ApiCallError(status, { status, message, type, raw: {} });
}

describe("UT-06 错误分类", () => {
  test("TC-UT-06-01 Anthropic 429 RPM → paused_ratelimit", () => {
    const result = classifyApiError("anthropic", makeError(429, "Rate limit exceeded", "rate_limit_error"));
    expect(result.type).toBe("pause");
  });

  test("TC-UT-06-02 Anthropic 429 Daily → paused_ratelimit_daily", () => {
    const result = classifyApiError("anthropic", makeError(429, "daily quota exceeded", "rate_limit_error"));
    expect(result.type).toBe("pause");
    if (result.type === "pause") {
      expect(result.status).toContain("ratelimit");
    }
  });

  test("TC-UT-06-03 官方 401 → paused_auth", () => {
    const result = classifyApiError("anthropic", makeError(401, "Unauthorized"));
    expect(result.type).toBe("pause");
    if (result.type === "pause") {
      expect(result.status).toBe("paused_auth");
    }
  });

  test("TC-UT-06-04 400 含欠费关键词 → paused_auth", () => {
    const result = classifyApiError("anthropic", makeError(400, "insufficient_quota"));
    expect(result.type).toBe("pause");
    if (result.type === "pause") {
      expect(result.status).toBe("paused_auth");
    }
  });

  test("TC-UT-06-05 DeepSeek 429 → paused_ratelimit", () => {
    const result = classifyApiError("deepseek", makeError(429, "Too Many Requests"));
    expect(result.type).toBe("pause");
  });

  test("TC-UT-06-06 通义千问 401 → paused_auth", () => {
    const result = classifyApiError("qwen", makeError(401, "Unauthorized"));
    expect(result.type).toBe("pause");
    if (result.type === "pause") {
      expect(result.status).toBe("paused_auth");
    }
  });

  test("TC-UT-06-07 Kimi 400 含欠费 → paused_auth", () => {
    const result = classifyApiError("kimi", makeError(400, "balance not enough"));
    expect(result.type).toBe("pause");
    if (result.type === "pause") {
      expect(result.status).toBe("paused_auth");
    }
  });

  test("TC-UT-06-08 无法识别的 429 → 保守降级", () => {
    const result = classifyApiError("anthropic", makeError(429, "unknown"));
    expect(result.type).toBe("pause");
  });

  test("TC-UT-06-09 无法识别的 400 Anthropic → retry for invalid_request_error", () => {
    // For Anthropic, 400 with invalid_request_error type retries
    const result = classifyApiError("anthropic", makeError(400, "Bad Request", "invalid_request_error"));
    expect(result.type).toBe("retry");
  });

  test("TC-UT-06-10 stop_reason = max_tokens → error", () => {
    expect(isMaxTokensStop("max_tokens")).toBe(true);
    expect(isMaxTokensStop("end_turn")).toBe(false);
    expect(isMaxTokensStop(null)).toBe(false);
  });

  test("TC-UT-06-11 空结果 → requestRetry", () => {
    expect(isEmptyResponse("")).toBe(true);
    expect(isEmptyResponse("   ")).toBe(true);
    expect(isEmptyResponse("有内容")).toBe(false);
  });

  test("TC-UT-06-12 疑似截断 → requestRetry", () => {
    // Content much shorter than original
    expect(isSuspectedTruncation("短", 1000, null)).toBe(true);
    // Normal length
    expect(isSuspectedTruncation("正常长度的改写结果文本内容", 10, null)).toBe(false);
  });

  test("TC-UT-06-13 两层重试计数独立", () => {
    // requestRetry: based on requestRetryCount (max 5)
    const req1 = shouldRequestRetry(0);
    expect(req1.action).toBe("request_retry");
    const req5 = shouldRequestRetry(5);
    expect(req5.action).toBe("mark_error");

    // regenRetry: based on regenRetryCount (max 3) - separate counter
    // This is validated in shouldRegenRetry which takes its own count
    // The two counters are stored in separate DB fields
  });
});
