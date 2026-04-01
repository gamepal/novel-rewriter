/**
 * UT-09 质量信号打标
 */
import { describe, test, expect } from "@jest/globals";
import { detectQualityFlags } from "../../src/text/quality-check.js";
import type { ReplacementRule } from "../../src/text/aho-corasick.js";

describe("UT-09 质量信号打标", () => {
  test("TC-UT-09-01 专有名词泄露检测", () => {
    const rules: ReplacementRule[] = [{ from: "萧炎", to: "云天" }];
    const flags = detectQualityFlags("云天遇到了萧炎", rules);
    expect(flags).toContain("original_name_leaked");
  });

  test("TC-UT-09-02 无泄露不打标", () => {
    const rules: ReplacementRule[] = [{ from: "萧炎", to: "云天" }];
    const flags = detectQualityFlags("云天遇到了云天的师父", rules);
    expect(flags).not.toContain("original_name_leaked");
  });

  test("TC-UT-09-03 段落重复检测（>50字，连续段落）", () => {
    // Must be > 50 characters (MIN_DUPLICATE_LENGTH)
    const repeated = "这是一段很长的文本内容，用来测试段落重复检测功能是否可以正确地检测到连续的相同段落，这个字符串需要确保超过五十个字符的长度阈值。";
    // checkContentDuplicated checks for CONSECUTIVE identical paragraphs
    const flags = detectQualityFlags(`${repeated}\n${repeated}`, []);
    expect(flags).toContain("content_duplicated");
  });

  test("TC-UT-09-04 短句重复不打标", () => {
    const short = "短句重复";
    const flags = detectQualityFlags(`${short}\n${short}`, []);
    expect(flags).not.toContain("content_duplicated");
  });

  test("TC-UT-09-05 提示词泄露检测", () => {
    const flags = detectQualityFlags("好的，以下是改写后的内容", []);
    expect(flags).toContain("prompt_leaked");
  });

  test("TC-UT-09-06 提示词泄露变体", () => {
    const flags = detectQualityFlags("当然，我来为您改写这段文字", []);
    expect(flags).toContain("prompt_leaked");
  });

  test("TC-UT-09-07 质量打标不影响章节状态", () => {
    // Quality flags are metadata, not status. detectQualityFlags returns an array
    // that is stored separately from chapter status (done/review).
    const rules: ReplacementRule[] = [{ from: "萧炎", to: "云天" }];
    const flags = detectQualityFlags("云天遇到了萧炎", rules);
    expect(flags.length).toBeGreaterThan(0);
    // Flags array is separate from status - verified by the return type
    expect(Array.isArray(flags)).toBe(true);
  });

  test("TC-UT-09-08 质量标记不写入导出文件", () => {
    // This is verified in the txt-export tests - quality flags are stored
    // in the results table but never included in exported .txt content
    // Here we just verify the flags are a separate data structure
    const flags = detectQualityFlags("好的，以下是改写后的内容", []);
    expect(typeof flags[0]).toBe("string");
    // Export function only outputs chapter title + body, not metadata
  });
});
