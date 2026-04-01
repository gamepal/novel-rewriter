/**
 * Prompt builder per PRD §7.2.
 *
 * Structure:
 * 【System】
 *   {preprocessedSynopsis (if provided, at top)}
 *   你是一个专业的小说精修编辑。改写强度：{level}。
 *   约束：{constraints based on switches}
 *   请直接输出改写后的正文...
 *
 * 【User - 前情提要】(if available)
 *   {context from previous chapter, last 500 chars}
 *
 * 【User - 本章正文】
 *   {chapter.preprocessedBody}
 *
 * 【Assistant Prefill】
 *   "　　" (forces output to start with full-width space)
 */

import type { CompletionRequest, ChatMessage } from "./types.js";
import type { PreviousContext } from "./context-builder.js";
import type { RewriteLevel } from "./retry.js";

export interface PromptConfig {
  /** Rewrite level */
  level: RewriteLevel;
  /** Constraints */
  keepWordCount: boolean;
  keepPlot: boolean;
  keepStyle: boolean;
  /** Global story background (after replacement) */
  preprocessedSynopsis?: string;
}

export interface PromptInput {
  /** Preprocessed chapter body (after hard replacement) */
  preprocessedBody: string;
  /** Previous chapter context */
  previousContext: PreviousContext;
  /** Prompt configuration */
  config: PromptConfig;
  /** Model name */
  model: string;
  /** Max tokens */
  maxTokens: number;
  /** Rolling structured summary (character states + plot summaries) */
  rollingContextText?: string;
}

const LEVEL_LABELS: Record<RewriteLevel, string> = {
  light: "轻度",
  medium: "中度",
  heavy: "重度",
};

function buildSystemPrompt(config: PromptConfig): string {
  const parts: string[] = [];

  // Global background at top (if provided)
  if (config.preprocessedSynopsis) {
    parts.push(config.preprocessedSynopsis);
    parts.push(""); // blank line
  }

  parts.push(
    `你是一个专业的小说精修编辑。改写强度：${LEVEL_LABELS[config.level]}。`
  );

  // Build constraints
  const constraints: string[] = [];
  if (config.keepWordCount) constraints.push("保持字数");
  if (config.keepPlot) constraints.push("保留剧情");
  if (config.keepStyle) constraints.push("保持风格");
  if (constraints.length > 0) {
    parts.push(`约束：${constraints.join(" / ")}`);
  }

  parts.push(
    "请直接输出改写后的正文，保留段落划分，每段以全角空格开头，不加任何解释。"
  );
  parts.push("注意：仅改写正文内容，不要修改或输出章节标题。");

  return parts.join("\n");
}

function buildUserMessage(
  preprocessedBody: string,
  previousContext: PreviousContext,
  rollingContextText?: string
): string {
  const parts: string[] = [];

  // Rolling context (character states + plot summaries)
  if (rollingContextText?.trim()) {
    parts.push(rollingContextText);
    parts.push("");
  }

  if (previousContext.text) {
    parts.push("【前情提要】（仅供上下文衔接参考，切勿重复改写）");
    parts.push(previousContext.text);
    parts.push("");
  }

  parts.push("【本章正文】");
  parts.push(preprocessedBody);

  return parts.join("\n");
}

/**
 * Build a CompletionRequest from the given inputs.
 */
export function buildPrompt(input: PromptInput): CompletionRequest {
  const systemPrompt = buildSystemPrompt(input.config);
  const userMessage = buildUserMessage(
    input.preprocessedBody,
    input.previousContext,
    input.rollingContextText
  );

  const messages: ChatMessage[] = [
    { role: "user", content: userMessage },
  ];

  return {
    model: input.model,
    messages,
    maxTokens: input.maxTokens,
    system: systemPrompt,
    assistantPrefill: "\u3000\u3000", // Full-width space × 2
  };
}
