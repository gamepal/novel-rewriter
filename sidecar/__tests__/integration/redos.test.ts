/**
 * IT-06 ReDoS 防护
 * Note: The current txt-parser uses a built-in chapter regex pattern.
 * This test verifies that parsing does not hang on adversarial input.
 */
import { describe, test, expect } from "@jest/globals";
import { parseTxtNovel } from "../../src/text/txt-parser.js";

describe("IT-06 ReDoS 防护", () => {
  test("TC-IT-06-01 大量文本不导致正则超时", () => {
    // Generate a large text that could trigger catastrophic backtracking
    // with a poorly written regex
    const longLine = "a".repeat(10000);
    const content = `第一章 测试\n${longLine}\n第二章 测试二\n${longLine}`;

    const start = Date.now();
    const result = parseTxtNovel(content);
    const elapsed = Date.now() - start;

    // Should complete within 5 seconds
    expect(elapsed).toBeLessThan(5000);
    expect(result.chapters.length).toBeGreaterThanOrEqual(1);
  });

  test("TC-IT-06-02 正常正则正常执行", () => {
    const content = "第1章 开始\n这是第一章的内容。\n第2章 继续\n这是第二章的内容。";

    const result = parseTxtNovel(content);
    expect(result.chapters.length).toBe(2);
    expect(result.chapters[0].title).toContain("第1章");
    expect(result.chapters[1].title).toContain("第2章");
  });
});
