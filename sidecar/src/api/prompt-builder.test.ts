import { describe, test, expect } from "@jest/globals";
import { buildPrompt } from "./prompt-builder.js";
import type { PreviousContext } from "./context-builder.js";

const noContext: PreviousContext = {
  text: null,
  source: null,
  sourceChapterId: null,
};

const withContext: PreviousContext = {
  text: "前一章的最后五百字内容",
  source: "done_review",
  sourceChapterId: "ch-prev",
};

describe("buildPrompt", () => {
  test("basic prompt with no context", () => {
    const req = buildPrompt({
      preprocessedBody: "这是替换后的正文",
      previousContext: noContext,
      config: {
        level: "medium",
        keepWordCount: true,
        keepPlot: true,
        keepStyle: true,
      },
      model: "claude-sonnet-4-5",
      maxTokens: 8192,
      cacheControl: true,
    });

    // System contains level and constraints
    expect(req.system).toContain("中度");
    expect(req.system).toContain("保持字数");
    expect(req.system).toContain("保留剧情");
    expect(req.system).toContain("保持风格");
    expect(req.system).toContain("全角空格");

    // User message has chapter body but no context
    expect(req.messages[0].content).toContain("本章正文");
    expect(req.messages[0].content).toContain("这是替换后的正文");
    expect(req.messages[0].content).not.toContain("前情提要");

    // Prefill
    expect(req.assistantPrefill).toBe("\u3000\u3000");

    // Model and maxTokens
    expect(req.model).toBe("claude-sonnet-4-5");
    expect(req.maxTokens).toBe(8192);
    expect(req.cacheControl).toBe(true);
  });

  test("prompt with previous context", () => {
    const req = buildPrompt({
      preprocessedBody: "本章正文内容",
      previousContext: withContext,
      config: {
        level: "light",
        keepWordCount: true,
        keepPlot: false,
        keepStyle: false,
      },
      model: "deepseek-chat",
      maxTokens: 8192,
      cacheControl: false,
    });

    // User message includes context
    expect(req.messages[0].content).toContain("前情提要");
    expect(req.messages[0].content).toContain("前一章的最后五百字内容");
    expect(req.messages[0].content).toContain("本章正文");
    expect(req.messages[0].content).toContain("本章正文内容");
  });

  test("prompt with synopsis", () => {
    const req = buildPrompt({
      preprocessedBody: "body",
      previousContext: noContext,
      config: {
        level: "heavy",
        keepWordCount: false,
        keepPlot: true,
        keepStyle: false,
        preprocessedSynopsis: "这是全局故事背景，经过替换",
      },
      model: "qwen-max",
      maxTokens: 8192,
      cacheControl: false,
    });

    // Synopsis at top of system
    expect(req.system).toContain("这是全局故事背景，经过替换");
    // Level
    expect(req.system).toContain("重度");
    // Only keepPlot constraint
    expect(req.system).toContain("保留剧情");
    expect(req.system).not.toContain("保持字数");
    expect(req.system).not.toContain("保持风格");
  });

  test("no constraints when all false", () => {
    const req = buildPrompt({
      preprocessedBody: "body",
      previousContext: noContext,
      config: {
        level: "light",
        keepWordCount: false,
        keepPlot: false,
        keepStyle: false,
      },
      model: "test",
      maxTokens: 4096,
      cacheControl: false,
    });

    expect(req.system).toContain("轻度");
    expect(req.system).not.toContain("约束：");
  });

  test("assistant prefill is full-width space x2", () => {
    const req = buildPrompt({
      preprocessedBody: "body",
      previousContext: noContext,
      config: {
        level: "medium",
        keepWordCount: true,
        keepPlot: true,
        keepStyle: true,
      },
      model: "test",
      maxTokens: 8192,
      cacheControl: false,
    });
    expect(req.assistantPrefill).toBe("\u3000\u3000");
  });
});
