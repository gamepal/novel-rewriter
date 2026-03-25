/**
 * Error classifier per PRD §8.
 *
 * Rules:
 * - HTTP 429 (official, RPM/TPM) → paused_ratelimit
 * - HTTP 429 (official, daily) → paused_ratelimit_daily
 * - HTTP 429 (proxy/unknown) → paused_ratelimit_daily (conservative)
 * - HTTP 401 (official) → paused_auth
 * - HTTP 400 (official, insufficient balance) → paused_auth
 * - HTTP 400/401 (proxy/unknown) → paused_auth (conservative)
 * - Other HTTP errors → requestRetry
 */

import type { ProviderName } from "./types.js";
import type { ApiCallError } from "./provider.js";
import type { NovelStatus } from "../db/novel-repo.js";

export type ErrorAction =
  | { type: "pause"; status: NovelStatus }
  | { type: "retry" }
  | { type: "error_no_retry"; reason: string };

/**
 * Check if a 429 error is a rate limit (RPM/TPM) vs daily quota.
 */
function classify429(
  providerName: ProviderName,
  error: ApiCallError
): ErrorAction {
  const raw = error.apiError.raw as any;
  const errorType = error.apiError.type ?? "";
  const message = error.apiError.message ?? "";

  // Anthropic: error.type = "rate_limit_error"
  if (providerName === "anthropic") {
    // Daily limit detection
    if (
      message.toLowerCase().includes("daily") ||
      message.toLowerCase().includes("quota")
    ) {
      return { type: "pause", status: "paused_ratelimit_daily" };
    }
    // Standard rate limit (RPM/TPM)
    if (errorType === "rate_limit_error") {
      return { type: "pause", status: "paused_ratelimit" };
    }
  }

  // DeepSeek: uses OpenAI format
  if (providerName === "deepseek") {
    if (
      message.includes("daily") ||
      message.includes("quota") ||
      message.includes("limit exceeded")
    ) {
      return { type: "pause", status: "paused_ratelimit_daily" };
    }
    if (errorType === "rate_limit_exceeded" || message.includes("rate")) {
      return { type: "pause", status: "paused_ratelimit" };
    }
  }

  // Qwen (通义千问)
  if (providerName === "qwen") {
    const code = raw?.error?.code ?? raw?.code ?? "";
    if (
      code === "DailyLimitExceeded" ||
      message.includes("daily") ||
      message.includes("quota")
    ) {
      return { type: "pause", status: "paused_ratelimit_daily" };
    }
    if (code === "Throttling" || message.includes("rate")) {
      return { type: "pause", status: "paused_ratelimit" };
    }
  }

  // Kimi
  if (providerName === "kimi") {
    if (message.includes("daily") || message.includes("quota")) {
      return { type: "pause", status: "paused_ratelimit_daily" };
    }
    if (message.includes("rate") || errorType === "rate_limit_exceeded") {
      return { type: "pause", status: "paused_ratelimit" };
    }
  }

  // Conservative fallback: unknown 429 → paused_ratelimit_daily
  return { type: "pause", status: "paused_ratelimit_daily" };
}

/**
 * Check if a 401/400 error is auth-related.
 */
function classify400401(
  providerName: ProviderName,
  error: ApiCallError
): ErrorAction {
  const message = error.apiError.message ?? "";
  const status = error.status;

  // 401 is always auth
  if (status === 401) {
    return { type: "pause", status: "paused_auth" };
  }

  // 400 with balance/billing indicators
  if (status === 400) {
    if (
      message.includes("balance") ||
      message.includes("billing") ||
      message.includes("insufficient") ||
      message.includes("欠费") ||
      message.includes("余额")
    ) {
      return { type: "pause", status: "paused_auth" };
    }

    // Anthropic: invalid_request_error might be a bad request, not auth
    if (providerName === "anthropic") {
      const errorType = error.apiError.type ?? "";
      if (errorType === "invalid_request_error") {
        return { type: "retry" };
      }
    }

    // Conservative fallback for unknown 400
    return { type: "pause", status: "paused_auth" };
  }

  return { type: "retry" };
}

/**
 * Classify an API error and determine the action to take.
 */
export function classifyApiError(
  providerName: ProviderName,
  error: ApiCallError
): ErrorAction {
  const status = error.status;

  // max_tokens stop reason is handled separately in the processing loop
  // This function handles HTTP-level errors only

  if (status === 429) {
    return classify429(providerName, error);
  }

  if (status === 401 || status === 400) {
    return classify400401(providerName, error);
  }

  // All other HTTP errors → requestRetry
  return { type: "retry" };
}

/**
 * Check if a stop reason indicates max_tokens (direct error, no retry per PRD).
 */
export function isMaxTokensStop(normalizedStopReason: string | null): boolean {
  return normalizedStopReason === "max_tokens";
}
