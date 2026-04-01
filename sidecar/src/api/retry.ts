/**
 * Two-tier retry system per PRD §7.3:
 *
 * Layer 1 - requestRetryCount (max 5):
 *   Triggered by: HTTP errors, timeouts, empty results, suspected truncation
 *   Exhausted: mark error, skip chapter
 *
 * Layer 2 - regenRetryCount (max 5):
 *   Triggered by: word count deviation, name leak, content duplication
 *   Condition: deviation_rate > threshold AND absolute_deviation > 100 chars
 *   Exhausted: mark review_final, skip chapter
 *
 * Thresholds by rewrite level (v4.6):
 *   - light: 8%
 *   - medium: 12%
 *   - heavy: 18%
 */

export type RewriteLevel = "light" | "medium" | "heavy";

const MAX_REQUEST_RETRIES = 5;
const MAX_REGEN_RETRIES = 5;
const MIN_ABSOLUTE_DEVIATION = 100; // chars

const DEVIATION_THRESHOLDS: Record<RewriteLevel, number> = {
  light: 0.08,
  medium: 0.12,
  heavy: 0.18,
};

export interface RetryDecision {
  action: "proceed" | "request_retry" | "regen_retry" | "mark_error" | "mark_review_final";
  reason?: string;
}

/**
 * Count Unicode characters excluding whitespace.
 * This is the standard word count metric per PRD.
 */
export function countWords(text: string): number {
  return [...text].filter((ch) => !/\s/.test(ch)).length;
}

/**
 * Calculate word count deviation.
 */
export function calculateDeviation(
  origWords: number,
  newWords: number
): { deviationRate: number; absoluteDeviation: number } {
  if (origWords === 0) {
    return { deviationRate: newWords > 0 ? 1 : 0, absoluteDeviation: newWords };
  }
  const absoluteDeviation = Math.abs(newWords - origWords);
  const deviationRate = absoluteDeviation / origWords;
  return { deviationRate, absoluteDeviation };
}

/**
 * Decide whether to retry a request-level failure.
 */
export function shouldRequestRetry(currentCount: number): RetryDecision {
  if (currentCount < MAX_REQUEST_RETRIES) {
    return { action: "request_retry" };
  }
  return {
    action: "mark_error",
    reason: `请求重试已达上限 (${MAX_REQUEST_RETRIES} 次)`,
  };
}

/**
 * Decide whether to retry a word-count deviation.
 */
export function shouldRegenRetry(
  currentCount: number,
  origWords: number,
  newWords: number,
  level: RewriteLevel
): RetryDecision {
  const threshold = DEVIATION_THRESHOLDS[level];
  const { deviationRate, absoluteDeviation } = calculateDeviation(
    origWords,
    newWords
  );

  // If within threshold OR absolute deviation ≤ 100, accept
  if (deviationRate <= threshold || absoluteDeviation <= MIN_ABSOLUTE_DEVIATION) {
    return { action: "proceed" };
  }

  // Exceeds threshold AND > 100 chars
  if (currentCount < MAX_REGEN_RETRIES) {
    return {
      action: "regen_retry",
      reason: `字数偏差 ${(deviationRate * 100).toFixed(1)}%（原文 ${origWords} / 改写 ${newWords}），重新生成`,
    };
  }

  return {
    action: "mark_review_final",
    reason: `字数偏差 ${(deviationRate * 100).toFixed(1)}%（原文 ${origWords} / 改写 ${newWords}），重试 ${MAX_REGEN_RETRIES} 次仍超限，标记待审`,
  };
}

/**
 * Check if a response is empty (empty or only whitespace).
 */
export function isEmptyResponse(content: string): boolean {
  return content.trim().length === 0;
}

/**
 * Check if a response appears truncated.
 * PRD: word count < original × 30% AND stop_reason is missing or abnormal
 */
export function isSuspectedTruncation(
  content: string,
  origWords: number,
  stopReason: string | null
): boolean {
  if (!content || origWords === 0) return false;
  const newWords = countWords(content);
  const ratio = newWords / origWords;
  // If stop_reason is normal end_turn, not truncated
  if (stopReason === "end_turn") return false;
  return ratio < 0.3;
}

/**
 * Strip trailing code block markers from AI output.
 * PRD §7.1 step 7: remove trailing ``` before saving.
 */
export function stripTrailingCodeBlock(content: string): string {
  return content.replace(/\s*```\s*$/, "");
}
