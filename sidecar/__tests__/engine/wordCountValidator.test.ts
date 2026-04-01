/**
 * UT-07 字数偏差控制
 */
import { describe, test, expect } from "@jest/globals";
import { shouldRegenRetry, shouldRequestRetry, countWords } from "../../src/api/retry.js";

describe("UT-07 字数偏差控制", () => {
  test("TC-UT-07-01 偏差在阈值内 → done (轻度 10%)", () => {
    // 1000 orig, 1050 new = +5%, within 10% light threshold
    const result = shouldRegenRetry(0, 1000, 1050, "light");
    expect(result.action).toBe("proceed");
  });

  test("TC-UT-07-02 偏差超阈值但绝对偏差≤100字 → done (兜底规则)", () => {
    // 100 orig, 120 new = +20% (exceeds 10% light), but abs diff = 20 ≤ 100
    const result = shouldRegenRetry(0, 100, 120, "light");
    expect(result.action).toBe("proceed");
  });

  test("TC-UT-07-03 偏差超阈值且绝对偏差>100字 → regenRetry", () => {
    // 1000 orig, 1200 new = +20% (exceeds 10%), abs diff = 200 > 100
    const result = shouldRegenRetry(0, 1000, 1200, "light");
    expect(result.action).toBe("regen_retry");
  });

  test("TC-UT-07-04 重度改写阈值 20%", () => {
    // 1000 orig, 1180 new = +18%, within 20% heavy threshold
    const result = shouldRegenRetry(0, 1000, 1180, "heavy");
    expect(result.action).toBe("proceed");
  });

  test("TC-UT-07-05 中度改写阈值 15%", () => {
    // 1000 orig, 1160 new = +16%, exceeds 15% medium threshold, abs > 100
    const result = shouldRegenRetry(0, 1000, 1160, "medium");
    expect(result.action).toBe("regen_retry");
  });

  test("TC-UT-07-06 regenRetry 耗尽 (3次) → review_final", () => {
    const result = shouldRegenRetry(3, 1000, 1200, "light");
    expect(result.action).toBe("mark_review_final");
  });

  test("TC-UT-07-07 requestRetry 耗尽 (5次) → error", () => {
    const result = shouldRequestRetry(5);
    expect(result.action).toBe("mark_error");
  });
});
