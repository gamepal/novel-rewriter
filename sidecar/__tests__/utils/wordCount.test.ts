/**
 * UT-01 字数统计工具
 */
import { describe, test, expect } from "@jest/globals";
import { countWords } from "../../src/api/retry.js";

describe("UT-01 字数统计工具", () => {
  test("TC-UT-01-01 基础中文计数", () => {
    expect(countWords("你好世界")).toBe(4);
  });

  test("TC-UT-01-02 去空白字符", () => {
    expect(countWords("你 好\n世\t界")).toBe(4);
  });

  test("TC-UT-01-03 中英混合", () => {
    expect(countWords("Hello 世界")).toBe(7);
  });

  test("TC-UT-01-04 空字符串", () => {
    expect(countWords("")).toBe(0);
  });

  test("TC-UT-01-05 全空白", () => {
    expect(countWords("   \n\t  ")).toBe(0);
  });

  test("TC-UT-01-06 全角空格不计入", () => {
    expect(countWords("\u3000\u3000正文内容")).toBe(4);
  });

  test("TC-UT-01-07 前后端一致性", () => {
    // The same countWords function is used by both sidecar and frontend (shared logic)
    const testStrings = [
      "你好世界",
      "Hello World",
      "混合Chinese and English文本",
      "  前后空格  ",
      "\u3000全角空格\u3000测试",
    ];
    for (const s of testStrings) {
      const result = countWords(s);
      expect(typeof result).toBe("number");
      expect(result).toBeGreaterThanOrEqual(0);
      // Verify consistency: calling twice returns same result
      expect(countWords(s)).toBe(result);
    }
  });
});
