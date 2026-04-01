import { describe, test, expect } from "@jest/globals";
import {
  countWords,
  calculateDeviation,
  shouldRequestRetry,
  shouldRegenRetry,
  isEmptyResponse,
  isSuspectedTruncation,
  stripTrailingCodeBlock,
} from "./retry.js";

describe("countWords", () => {
  test("counts Chinese characters excluding whitespace", () => {
    expect(countWords("你好世界")).toBe(4);
  });

  test("excludes spaces, tabs, newlines", () => {
    expect(countWords("你 好\t世\n界")).toBe(4);
  });

  test("counts mixed Chinese and ASCII", () => {
    expect(countWords("Hello世界")).toBe(7);
  });

  test("empty string returns 0", () => {
    expect(countWords("")).toBe(0);
  });

  test("whitespace only returns 0", () => {
    expect(countWords("   \n\t  ")).toBe(0);
  });

  test("full-width spaces excluded", () => {
    // \u3000 is ideographic space
    expect(countWords("\u3000\u3000正文内容")).toBe(4);
  });
});

describe("calculateDeviation", () => {
  test("no deviation", () => {
    const { deviationRate, absoluteDeviation } = calculateDeviation(1000, 1000);
    expect(deviationRate).toBe(0);
    expect(absoluteDeviation).toBe(0);
  });

  test("10% increase", () => {
    const { deviationRate, absoluteDeviation } = calculateDeviation(1000, 1100);
    expect(deviationRate).toBeCloseTo(0.1);
    expect(absoluteDeviation).toBe(100);
  });

  test("20% decrease", () => {
    const { deviationRate, absoluteDeviation } = calculateDeviation(1000, 800);
    expect(deviationRate).toBeCloseTo(0.2);
    expect(absoluteDeviation).toBe(200);
  });

  test("zero original words", () => {
    const { deviationRate } = calculateDeviation(0, 100);
    expect(deviationRate).toBe(1);
  });
});

describe("shouldRequestRetry", () => {
  test("count 0 → retry", () => {
    expect(shouldRequestRetry(0).action).toBe("request_retry");
  });

  test("count 4 → retry (last chance)", () => {
    expect(shouldRequestRetry(4).action).toBe("request_retry");
  });

  test("count 5 → mark_error (exhausted)", () => {
    const decision = shouldRequestRetry(5);
    expect(decision.action).toBe("mark_error");
    expect(decision.reason).toContain("5");
  });

  test("count 10 → mark_error", () => {
    expect(shouldRequestRetry(10).action).toBe("mark_error");
  });
});

describe("shouldRegenRetry", () => {
  test("within threshold → proceed", () => {
    // 1000 orig, 1080 new → 8% deviation, light threshold is 10%
    const decision = shouldRegenRetry(0, 1000, 1080, "light");
    expect(decision.action).toBe("proceed");
  });

  test("absolute deviation ≤ 100 → proceed even if rate exceeds", () => {
    // 200 orig, 230 new → 15% rate but only 30 chars → proceed
    const decision = shouldRegenRetry(0, 200, 230, "light");
    expect(decision.action).toBe("proceed");
  });

  test("exceeds threshold AND > 100 chars → regen_retry", () => {
    // 1000 orig, 1200 new → 20% rate, 200 chars absolute
    const decision = shouldRegenRetry(0, 1000, 1200, "light"); // light threshold 10%
    expect(decision.action).toBe("regen_retry");
  });

  test("medium threshold: 15%", () => {
    // 1000 orig, 1140 new → 14% → proceed
    expect(shouldRegenRetry(0, 1000, 1140, "medium").action).toBe("proceed");
    // 1000 orig, 1260 new → 26% → regen
    expect(shouldRegenRetry(0, 1000, 1260, "medium").action).toBe(
      "regen_retry"
    );
  });

  test("heavy threshold: 20%", () => {
    // 1000 orig, 1190 new → 19% → proceed
    expect(shouldRegenRetry(0, 1000, 1190, "heavy").action).toBe("proceed");
    // 1000 orig, 1300 new → 30% → regen
    expect(shouldRegenRetry(0, 1000, 1300, "heavy").action).toBe(
      "regen_retry"
    );
  });

  test("3 retries exhausted → mark_review_final", () => {
    const decision = shouldRegenRetry(3, 1000, 1500, "light");
    expect(decision.action).toBe("mark_review_final");
    expect(decision.reason).toContain("待审");
  });

  test("count 2 → regen_retry (last chance)", () => {
    const decision = shouldRegenRetry(2, 1000, 1500, "light");
    expect(decision.action).toBe("regen_retry");
  });
});

describe("isEmptyResponse", () => {
  test("empty string", () => expect(isEmptyResponse("")).toBe(true));
  test("whitespace only", () => expect(isEmptyResponse("   \n\t")).toBe(true));
  test("non-empty", () => expect(isEmptyResponse("content")).toBe(false));
});

describe("isSuspectedTruncation", () => {
  test("< 30% of original → truncated", () => {
    // 1000 orig chars, only 200 new chars, no stop_reason
    const text = "x".repeat(200);
    expect(isSuspectedTruncation(text, 1000, null)).toBe(true);
  });

  test("< 30% but stop_reason is end_turn → not truncated", () => {
    const text = "x".repeat(200);
    expect(isSuspectedTruncation(text, 1000, "end_turn")).toBe(false);
  });

  test("> 30% → not truncated", () => {
    const text = "x".repeat(400);
    expect(isSuspectedTruncation(text, 1000, null)).toBe(false);
  });

  test("empty content", () => {
    expect(isSuspectedTruncation("", 1000, null)).toBe(false);
  });
});

describe("stripTrailingCodeBlock", () => {
  test("removes trailing ```", () => {
    expect(stripTrailingCodeBlock("content```")).toBe("content");
  });

  test("removes trailing ``` with whitespace", () => {
    expect(stripTrailingCodeBlock("content\n```\n")).toBe("content");
  });

  test("no trailing ``` → unchanged", () => {
    expect(stripTrailingCodeBlock("normal content")).toBe("normal content");
  });

  test("``` in middle → unchanged", () => {
    expect(stripTrailingCodeBlock("```code```more")).toBe("```code```more");
  });
});
