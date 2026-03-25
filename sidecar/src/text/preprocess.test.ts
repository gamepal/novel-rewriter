import { describe, test, expect } from "@jest/globals";
import { preprocess } from "./preprocess.js";

describe("preprocess", () => {
  const rules = [
    { from: "张无忌", to: "李明远" },
    { from: "赵敏", to: "苏雅琳" },
    { from: "明教", to: "天道宗" },
  ];

  test("replaces in body", () => {
    const result = preprocess({
      origBody: "张无忌使出乾坤大挪移",
      origTitle: "第一章",
      synopsis: "",
      rules,
    });
    expect(result.preprocessedBody).toBe("李明远使出乾坤大挪移");
    expect(result.bodyMatches.length).toBe(1);
  });

  test("replaces in title (not AI-rewritten per PRD)", () => {
    const result = preprocess({
      origBody: "",
      origTitle: "张无忌大战赵敏",
      synopsis: "",
      rules,
    });
    expect(result.preprocessedTitle).toBe("李明远大战苏雅琳");
    expect(result.titleMatches.length).toBe(2);
  });

  test("replaces in synopsis (global background)", () => {
    const result = preprocess({
      origBody: "",
      origTitle: "",
      synopsis: "明教是武林第一大教，教主张无忌",
      rules,
    });
    expect(result.preprocessedSynopsis).toBe(
      "天道宗是武林第一大教，教主李明远"
    );
    expect(result.synopsisMatches.length).toBe(2);
  });

  test("all three fields use same rules in one call", () => {
    const result = preprocess({
      origBody: "张无忌在明教",
      origTitle: "赵敏来访",
      synopsis: "明教教主张无忌与赵敏的故事",
      rules,
    });
    expect(result.preprocessedBody).toBe("李明远在天道宗");
    expect(result.preprocessedTitle).toBe("苏雅琳来访");
    expect(result.preprocessedSynopsis).toBe(
      "天道宗教主李明远与苏雅琳的故事"
    );
  });

  test("empty rules returns unchanged text", () => {
    const result = preprocess({
      origBody: "原文",
      origTitle: "标题",
      synopsis: "背景",
      rules: [],
    });
    expect(result.preprocessedBody).toBe("原文");
    expect(result.preprocessedTitle).toBe("标题");
    expect(result.preprocessedSynopsis).toBe("背景");
  });

  test("empty inputs handled", () => {
    const result = preprocess({
      origBody: "",
      origTitle: "",
      synopsis: "",
      rules,
    });
    expect(result.preprocessedBody).toBe("");
    expect(result.preprocessedTitle).toBe("");
    expect(result.preprocessedSynopsis).toBe("");
  });
});
