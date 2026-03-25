import { describe, test, expect } from "@jest/globals";
import {
  checkOriginalNameLeaked,
  checkContentDuplicated,
  checkPromptLeaked,
  detectQualityFlags,
} from "./quality-check.js";

describe("checkOriginalNameLeaked", () => {
  test("detects leaked original name", () => {
    const rules = [
      { from: "张无忌", to: "李明远" },
      { from: "赵敏", to: "苏雅琳" },
    ];
    expect(checkOriginalNameLeaked("李明远和张无忌", rules)).toBe(true);
  });

  test("no leak when all names replaced", () => {
    const rules = [{ from: "张无忌", to: "李明远" }];
    expect(checkOriginalNameLeaked("李明远大战群雄", rules)).toBe(false);
  });

  test("ignores single-char rules", () => {
    const rules = [{ from: "张", to: "李" }];
    expect(checkOriginalNameLeaked("张三来了", rules)).toBe(false);
  });

  test("empty body → no leak", () => {
    const rules = [{ from: "张三", to: "李四" }];
    expect(checkOriginalNameLeaked("", rules)).toBe(false);
  });
});

describe("checkContentDuplicated", () => {
  test("detects consecutive identical paragraphs > 50 chars", () => {
    const longPara = "这是一段很长的内容".repeat(10); // > 50 chars
    const body = `${longPara}\n${longPara}`;
    expect(checkContentDuplicated(body)).toBe(true);
  });

  test("no duplicate with different paragraphs", () => {
    const body = "第一段内容".repeat(15) + "\n" + "第二段内容".repeat(15);
    expect(checkContentDuplicated(body)).toBe(false);
  });

  test("short duplicate paragraphs → no flag", () => {
    const body = "短段\n短段";
    expect(checkContentDuplicated(body)).toBe(false);
  });

  test("non-consecutive duplicates → no flag", () => {
    const longPara = "重复内容".repeat(15);
    const body = `${longPara}\n其他段落\n${longPara}`;
    expect(checkContentDuplicated(body)).toBe(false);
  });
});

describe("checkPromptLeaked", () => {
  test("detects AI explanation text", () => {
    expect(checkPromptLeaked("好的，以下是改写后的正文：\n　　...")).toBe(true);
  });

  test("detects English AI explanation", () => {
    expect(checkPromptLeaked("Here is the rewritten text...")).toBe(true);
  });

  test("no leak in normal text", () => {
    expect(checkPromptLeaked("　　天色渐暗，主角走在回家的路上")).toBe(false);
  });

  test("leak pattern deep in text → no flag (only checks first 200 chars)", () => {
    const body = "x".repeat(300) + "好的，以下是改写后的";
    expect(checkPromptLeaked(body)).toBe(false);
  });
});

describe("detectQualityFlags", () => {
  test("returns all triggered flags", () => {
    const rules = [{ from: "张三", to: "李四" }];
    const longPara = "重复段落内容".repeat(10);
    const body = `好的，以下是改写后的内容\n${longPara}\n${longPara}\n张三还在`;
    const flags = detectQualityFlags(body, rules);
    expect(flags).toContain("original_name_leaked");
    expect(flags).toContain("content_duplicated");
    expect(flags).toContain("prompt_leaked");
  });

  test("returns empty array when clean", () => {
    const rules = [{ from: "张三", to: "李四" }];
    const body = "　　李四走在路上，天色已晚。";
    expect(detectQualityFlags(body, rules)).toEqual([]);
  });

  test("returns only triggered flags", () => {
    const rules = [{ from: "张三", to: "李四" }];
    const body = "　　张三走在路上"; // name leaked but no dup/prompt leak
    const flags = detectQualityFlags(body, rules);
    expect(flags).toEqual(["original_name_leaked"]);
  });
});
