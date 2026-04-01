/**
 * Rolling structured summary per PRD §7.3.
 *
 * Three-layer context:
 * 1. Near-chapter tail: last 500 chars of previous chapter newBody (handled by context-builder)
 * 2. Character state table: maintained per-chapter, ≤300 chars
 * 3. Plot node summary: generated every 10 chapters, ≤200 chars
 *
 * After each chapter completes, a lightweight prompt extracts character state
 * changes and merges them into the global state table.
 */

import type { ProviderName, CompletionRequest } from "./types.js";
import { callProvider } from "./provider.js";

export interface RollingContext {
  /** Current character-state table (≤300 chars) */
  characterStates: string;
  /** Plot summaries, one per 10-chapter block */
  plotSummaries: string[];
}

const EMPTY_CONTEXT: RollingContext = {
  characterStates: "",
  plotSummaries: [],
};

export function parseRollingContext(json: string): RollingContext {
  try {
    const parsed = JSON.parse(json);
    return {
      characterStates: parsed.characterStates ?? "",
      plotSummaries: parsed.plotSummaries ?? [],
    };
  } catch {
    return { ...EMPTY_CONTEXT };
  }
}

export function serializeRollingContext(ctx: RollingContext): string {
  return JSON.stringify(ctx);
}

/**
 * Build the rolling context text for prompt inclusion.
 */
export function buildRollingContextText(ctx: RollingContext): string {
  const parts: string[] = [];

  if (ctx.characterStates.trim()) {
    parts.push("【人物状态】");
    parts.push(ctx.characterStates);
  }

  if (ctx.plotSummaries.length > 0) {
    parts.push("【剧情摘要】");
    parts.push(ctx.plotSummaries.join("\n"));
  }

  return parts.join("\n");
}

/**
 * Extract character state changes from a completed chapter.
 * Returns updated character state text (≤300 chars).
 */
export async function extractCharacterStates(
  providerName: ProviderName,
  apiKey: string,
  model: string,
  currentStates: string,
  chapterContent: string,
  customFetch?: typeof fetch
): Promise<string> {
  const prompt = `你是一个小说分析助手。根据以下章节内容，更新人物状态表。
规则：仅记录主要角色的当前位置、状态和关系变化。保持简洁，不超过300字。
如果没有显著变化，返回原状态表。

当前人物状态表：
${currentStates || "（无）"}

本章内容（节选前1000字）：
${chapterContent.slice(0, 1000)}

请直接输出更新后的人物状态表，不要任何解释：`;

  try {
    const request: CompletionRequest = {
      model,
      messages: [{ role: "user", content: prompt }],
      maxTokens: 512,
      system: "你是一个精简的小说分析工具，只输出结果，不加任何解释。",
    };

    const response = await callProvider(providerName, apiKey, request, customFetch);
    // Truncate to 300 chars
    const result = response.content.trim();
    return [...result].slice(0, 300).join("");
  } catch (err) {
    console.error("[rolling-context] Failed to extract character states:", err);
    return currentStates; // Keep existing on error
  }
}

/**
 * Generate a plot summary for a block of chapters.
 * Returns summary text (≤200 chars).
 */
export async function generatePlotSummary(
  providerName: ProviderName,
  apiKey: string,
  model: string,
  chapterSummaries: string,
  customFetch?: typeof fetch
): Promise<string> {
  const prompt = `概括以下章节的关键剧情节点，不超过200字：

${chapterSummaries}

请直接输出剧情摘要：`;

  try {
    const request: CompletionRequest = {
      model,
      messages: [{ role: "user", content: prompt }],
      maxTokens: 256,
      system: "你是一个精简的小说分析工具，只输出结果。",
    };

    const response = await callProvider(providerName, apiKey, request, customFetch);
    const result = response.content.trim();
    return [...result].slice(0, 200).join("");
  } catch (err) {
    console.error("[rolling-context] Failed to generate plot summary:", err);
    return "";
  }
}
