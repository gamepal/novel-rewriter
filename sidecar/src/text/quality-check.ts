/**
 * Quality signal detection per PRD §8.1.
 *
 * Three signals, auto-tagged, no blocking:
 * 1. original_name_leaked: replacement table source words still in output
 * 2. content_duplicated: consecutive identical paragraphs > 50 chars
 * 3. prompt_leaked: AI explanation text detected
 */

import type { ReplacementRule } from "./aho-corasick.js";
import type { QualityFlag } from "../db/result-repo.js";

const PROMPT_LEAK_PATTERNS = [
  "好的，以下是",
  "好的,以下是",
  "以下是改写后的",
  "以下是修改后的",
  "根据您的要求",
  "根据你的要求",
  "我来为您",
  "我来为你",
  "Here is the",
  "I've rewritten",
  "I have rewritten",
];

const MIN_DUPLICATE_LENGTH = 50;

/**
 * Check if any source words from the replacement rules still appear in the output.
 */
export function checkOriginalNameLeaked(
  newBody: string,
  rules: ReplacementRule[]
): boolean {
  for (const rule of rules) {
    if (rule.from.length >= 2 && newBody.includes(rule.from)) {
      return true;
    }
  }
  return false;
}

/**
 * Check if there are consecutive identical paragraphs > 50 chars.
 */
export function checkContentDuplicated(newBody: string): boolean {
  const paragraphs = newBody
    .split(/\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  for (let i = 1; i < paragraphs.length; i++) {
    if (
      paragraphs[i].length > MIN_DUPLICATE_LENGTH &&
      paragraphs[i] === paragraphs[i - 1]
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Check if the output contains prompt-leaked AI explanation text.
 */
export function checkPromptLeaked(newBody: string): boolean {
  const prefix = newBody.slice(0, 200); // Only check beginning
  for (const pattern of PROMPT_LEAK_PATTERNS) {
    if (prefix.includes(pattern)) {
      return true;
    }
  }
  return false;
}

/**
 * Strip prompt leak text from the beginning of the output.
 * Returns the cleaned text (removes the leaked prompt prefix line).
 */
export function stripPromptLeak(newBody: string): string {
  const lines = newBody.split("\n");
  // Check first few lines for prompt patterns
  let stripCount = 0;
  for (let i = 0; i < Math.min(3, lines.length); i++) {
    const line = lines[i].trim();
    if (PROMPT_LEAK_PATTERNS.some((p) => line.includes(p))) {
      stripCount = i + 1;
    }
  }
  if (stripCount > 0) {
    return lines.slice(stripCount).join("\n").trimStart();
  }
  return newBody;
}

/**
 * Check quality signals that should trigger automatic regen.
 * Returns flags that require regen (name leak, content duplicate).
 */
export function checkRegenTriggers(
  newBody: string,
  rules: ReplacementRule[]
): QualityFlag[] {
  const flags: QualityFlag[] = [];
  if (checkOriginalNameLeaked(newBody, rules)) {
    flags.push("original_name_leaked");
  }
  if (checkContentDuplicated(newBody)) {
    flags.push("content_duplicated");
  }
  return flags;
}

/**
 * Run all quality checks and return the list of triggered flags.
 */
export function detectQualityFlags(
  newBody: string,
  rules: ReplacementRule[]
): QualityFlag[] {
  const flags: QualityFlag[] = [];

  if (checkOriginalNameLeaked(newBody, rules)) {
    flags.push("original_name_leaked");
  }
  if (checkContentDuplicated(newBody)) {
    flags.push("content_duplicated");
  }
  if (checkPromptLeaked(newBody)) {
    flags.push("prompt_leaked");
  }

  return flags;
}
