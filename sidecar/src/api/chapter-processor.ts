/**
 * Single-chapter processor per PRD §7.1.
 * Orchestrates: check terminal → preprocess → context → prompt → API call → validate → save
 */

import type Database from "better-sqlite3";
import type { ProviderName } from "./types.js";
import type { ReplacementRule } from "../text/aho-corasick.js";
import type { RewriteLevel } from "./retry.js";
import { ChapterRepo } from "../db/chapter-repo.js";
import { ResultRepo } from "../db/result-repo.js";
import { NovelRepo } from "../db/novel-repo.js";
import { EventRepo } from "../db/event-repo.js";
import { preprocess } from "../text/preprocess.js";
import { buildPreviousContext } from "./context-builder.js";
import { buildPrompt } from "./prompt-builder.js";
import type { PromptConfig } from "./prompt-builder.js";
import { callProvider, normalizeStopReason, ApiCallError } from "./provider.js";
import { classifyApiError, isMaxTokensStop } from "./error-classifier.js";
import {
  countWords,
  shouldRequestRetry,
  shouldRegenRetry,
  isEmptyResponse,
  isSuspectedTruncation,
  stripTrailingCodeBlock,
} from "./retry.js";
import { detectQualityFlags, stripPromptLeak, checkRegenTriggers, checkPromptLeaked } from "../text/quality-check.js";
import { hasCheckpointStatus, writeCheckpoint, isTerminalStatus } from "./checkpoint.js";
import { parseRollingContext, serializeRollingContext, buildRollingContextText, extractCharacterStates, generatePlotSummary } from "./rolling-context.js";
import type { TerminalStatus } from "./checkpoint.js";

export interface ChapterProcessorConfig {
  providerName: ProviderName;
  apiKey: string;
  model: string;
  maxTokens: number;
  level: RewriteLevel;
  keepWordCount: boolean;
  keepPlot: boolean;
  keepStyle: boolean;
  rules: ReplacementRule[];
  preprocessedSynopsis?: string;
  /** Data directory for checkpoint files */
  dataDir?: string;
  /** Token bucket for rate limiting */
  tokenBucket?: import("./token-bucket.js").TokenBucket;
  customFetch?: typeof fetch;
}

export type ProcessResult =
  | { outcome: "done" }
  | { outcome: "review_final"; reason: string }
  | { outcome: "error"; reason: string }
  | { outcome: "skipped"; reason: string }
  | { outcome: "paused"; status: string };

/**
 * Process a single chapter.
 * Writes chapter checkpoint on terminal outcomes (done/review/error/skipped).
 */
export async function processChapter(
  db: Database.Database,
  novelId: string,
  chapterId: string,
  config: ChapterProcessorConfig
): Promise<ProcessResult> {
  const result = await processChapterInternal(db, novelId, chapterId, config);

  // Write checkpoint for terminal outcomes
  if (config.dataDir && result.outcome !== "paused") {
    const statusMap: Record<string, TerminalStatus> = {
      done: "done",
      review_final: "review_final",
      error: "error",
      skipped: "skipped",
    };
    const checkpointStatus = statusMap[result.outcome];
    if (checkpointStatus) {
      try {
        writeCheckpoint(config.dataDir, novelId, chapterId, checkpointStatus);
      } catch (err) {
        console.error(`[checkpoint] Failed to write checkpoint for ${chapterId}:`, err);
      }
    }
  }

  return result;
}

async function processChapterInternal(
  db: Database.Database,
  novelId: string,
  chapterId: string,
  config: ChapterProcessorConfig
): Promise<ProcessResult> {
  const chapterRepo = new ChapterRepo(db);
  const resultRepo = new ResultRepo(db);
  const novelRepo = new NovelRepo(db);
  const eventRepo = new EventRepo(db);

  // 1. Check for existing terminal result (prevent duplicate)
  // Check checkpoint file first (survives service restarts)
  if (config.dataDir && hasCheckpointStatus(config.dataDir, novelId, chapterId)) {
    return { outcome: "skipped", reason: "检查点已有终态" };
  }
  const existingResult = resultRepo.getById(chapterId);
  if (existingResult && resultRepo.hasTerminalStatus(chapterId)) {
    return { outcome: "skipped", reason: "已有终态结果" };
  }

  const chapter = chapterRepo.getById(chapterId);
  if (!chapter) {
    return { outcome: "error", reason: "章节不存在" };
  }

  // Skip empty chapters
  if (chapter.orig_body.trim().length === 0) {
    if (!existingResult) {
      resultRepo.create({ chapterId, novelId });
    }
    resultRepo.updateStatus(chapterId, "skipped");
    eventRepo.create({
      novelTaskId: novelId,
      eventType: "chapter_skipped",
      chapterId,
      meta: { reason: "empty_body" },
    });
    novelRepo.incrementCounts(novelId, "skipped_count");
    return { outcome: "skipped", reason: "章节正文为空" };
  }

  // 2. Preprocessing (hard replacement)
  const preprocessed = preprocess({
    origBody: chapter.orig_body,
    origTitle: chapter.orig_title,
    synopsis: config.preprocessedSynopsis ?? "",
    rules: config.rules,
  });
  chapterRepo.updatePreprocessed(
    chapterId,
    preprocessed.preprocessedTitle,
    preprocessed.preprocessedBody
  );

  // Create or reset result
  if (!existingResult) {
    resultRepo.create({ chapterId, novelId });
  }
  resultRepo.updateStatus(chapterId, "processing");

  eventRepo.create({
    novelTaskId: novelId,
    eventType: "chapter_started",
    chapterId,
  });

  // 3. Context building
  const previousContext = buildPreviousContext(db, novelId, chapter.idx);

  // 4. Build prompt
  const promptConfig: PromptConfig = {
    level: config.level,
    keepWordCount: config.keepWordCount,
    keepPlot: config.keepPlot,
    keepStyle: config.keepStyle,
    preprocessedSynopsis: preprocessed.preprocessedSynopsis || undefined,
  };

  // Load rolling context for prompt
  const novel = novelRepo.getById(novelId);
  const rollingCtx = novel ? parseRollingContext(novel.rolling_context) : undefined;
  const rollingText = rollingCtx ? buildRollingContextText(rollingCtx) : undefined;

  const prompt = buildPrompt({
    preprocessedBody: preprocessed.preprocessedBody,
    previousContext,
    config: promptConfig,
    model: config.model,
    maxTokens: config.maxTokens,
    rollingContextText: rollingText,
  });

  // 5-6. API call with retry loop
  let lastContent = "";
  let lastStopReason: string | null = null;
  let lastPromptTokens = 0;
  let lastCompletionTokens = 0;

  // Request retry loop (Layer 1)
  while (true) {
    const currentResult = resultRepo.getById(chapterId);
    if (!currentResult) break;

    try {
      // Token bucket rate limiting
      if (config.tokenBucket) {
        await config.tokenBucket.waitAndConsume();
      }
      const response = await callProvider(
        config.providerName,
        config.apiKey,
        prompt,
        config.customFetch
      );

      lastContent = stripTrailingCodeBlock(response.content);
      lastStopReason = normalizeStopReason(
        config.providerName,
        response.stopReason
      );
      lastPromptTokens = response.promptTokens;
      lastCompletionTokens = response.completionTokens;

      // Record tokens
      resultRepo.updateTokens(chapterId, lastPromptTokens, lastCompletionTokens);
      novelRepo.addTokens(novelId, lastPromptTokens, lastCompletionTokens);

      // 5. Check stop_reason first
      if (isMaxTokensStop(lastStopReason)) {
        resultRepo.updateStatus(chapterId, "error");
        resultRepo.setError(
          chapterId,
          "超长截断，请拆分后重跑",
          "max_tokens"
        );
        eventRepo.create({
          novelTaskId: novelId,
          eventType: "chapter_failed",
          chapterId,
          meta: { reason: "max_tokens" },
        });
        novelRepo.incrementCounts(novelId, "error_count");
        return { outcome: "error", reason: "超长截断" };
      }

      // Check empty
      if (isEmptyResponse(lastContent)) {
        const retryCount = resultRepo.incrementRequestRetryCount(chapterId);
        const decision = shouldRequestRetry(retryCount);
        if (decision.action === "mark_error") {
          resultRepo.updateStatus(chapterId, "error");
          resultRepo.setError(chapterId, "空结果", "empty");
          eventRepo.create({
            novelTaskId: novelId,
            eventType: "chapter_failed",
            chapterId,
            meta: { reason: "empty" },
          });
          novelRepo.incrementCounts(novelId, "error_count");
          return { outcome: "error", reason: "空结果" };
        }
        continue; // retry
      }

      // Check suspected truncation
      if (
        isSuspectedTruncation(lastContent, chapter.orig_words, lastStopReason)
      ) {
        const retryCount = resultRepo.incrementRequestRetryCount(chapterId);
        const decision = shouldRequestRetry(retryCount);
        if (decision.action === "mark_error") {
          resultRepo.updateStatus(chapterId, "error");
          resultRepo.setError(chapterId, "疑似截断", "truncated");
          eventRepo.create({
            novelTaskId: novelId,
            eventType: "chapter_failed",
            chapterId,
            meta: { reason: "truncated" },
          });
          novelRepo.incrementCounts(novelId, "error_count");
          return { outcome: "error", reason: "疑似截断" };
        }
        continue; // retry
      }

      // Got a valid response, break out of request retry loop
      break;
    } catch (err) {
      if (err instanceof ApiCallError) {
        const action = classifyApiError(config.providerName, err);

        if (action.type === "pause") {
          resultRepo.updateStatus(chapterId, "pending"); // reset to pending
          return { outcome: "paused", status: action.status };
        }

        // retry
        const retryCount = resultRepo.incrementRequestRetryCount(chapterId);
        const decision = shouldRequestRetry(retryCount);
        if (decision.action === "mark_error") {
          resultRepo.updateStatus(chapterId, "error");
          resultRepo.setError(chapterId, err.message, "api_error");
          eventRepo.create({
            novelTaskId: novelId,
            eventType: "chapter_failed",
            chapterId,
            meta: { reason: "api_error", message: err.message },
          });
          novelRepo.incrementCounts(novelId, "error_count");
          return { outcome: "error", reason: err.message };
        }
        continue; // retry
      }
      throw err; // unknown error
    }
  }

  // 5.5. Quality gate: auto-strip prompt leaks, check regen triggers
  if (checkPromptLeaked(lastContent)) {
    lastContent = stripPromptLeak(lastContent);
  }

  // 6. Word count + quality validation (Layer 2 - regen retry)
  let newWords = countWords(lastContent);
  const origWords = chapter.orig_words;

  while (true) {
    const currentResult = resultRepo.getById(chapterId);
    if (!currentResult) break;
    const decision = shouldRegenRetry(
      currentResult.regen_retry_count,
      origWords,
      newWords,
      config.level
    );

    // Check quality regen triggers (name leak, content duplication)
    const qualityTriggers = checkRegenTriggers(lastContent, config.rules);

    if (decision.action === "proceed" && qualityTriggers.length === 0) {
      break; // accept the result - word count OK and no quality issues
    }

    // If word count OK but quality failed, override decision to regen
    if (decision.action === "proceed" && qualityTriggers.length > 0) {
      if (currentResult.regen_retry_count >= 5) {
        // Exhausted regen retries due to quality issues
        const wordDiffPct =
          origWords > 0 ? ((newWords - origWords) / origWords) * 100 : 0;
        resultRepo.updateBody(chapterId, lastContent, newWords, wordDiffPct);
        resultRepo.updateStatus(chapterId, "review_final");
        resultRepo.updateStopReason(chapterId, lastStopReason ?? "");
        resultRepo.setError(chapterId, `质量检查未通过: ${qualityTriggers.join(", ")}`, "quality");
        resultRepo.setQualityFlags(chapterId, qualityTriggers);
        eventRepo.create({
          novelTaskId: novelId,
          eventType: "chapter_review_final",
          chapterId,
          meta: { reason: "quality", flags: qualityTriggers },
        });
        novelRepo.incrementCounts(novelId, "review_final_count");
        return { outcome: "review_final", reason: `质量检查未通过: ${qualityTriggers.join(", ")}` };
      }
      // Fall through to regen
    }

    if (decision.action === "mark_review_final") {
      // Save the content but mark as review
      const wordDiffPct =
        origWords > 0 ? ((newWords - origWords) / origWords) * 100 : 0;
      resultRepo.updateBody(chapterId, lastContent, newWords, wordDiffPct);
      resultRepo.updateStatus(chapterId, "review_final");
      resultRepo.updateStopReason(chapterId, lastStopReason ?? "");
      resultRepo.setError(chapterId, decision.reason ?? "", "word_count");
      eventRepo.create({
        novelTaskId: novelId,
        eventType: "chapter_review_final",
        chapterId,
        meta: { reason: "word_count", newWords, origWords },
      });
      novelRepo.incrementCounts(novelId, "review_final_count");

      // Quality flags
      const flags = detectQualityFlags(lastContent, config.rules);
      if (flags.length > 0) {
        resultRepo.setQualityFlags(chapterId, flags);
      }

      return { outcome: "review_final", reason: decision.reason ?? "" };
    }

    // regen_retry: call API again
    resultRepo.incrementRegenRetryCount(chapterId);

    try {
      // Token bucket rate limiting
      if (config.tokenBucket) {
        await config.tokenBucket.waitAndConsume();
      }
      const response = await callProvider(
        config.providerName,
        config.apiKey,
        prompt,
        config.customFetch
      );

      lastContent = stripTrailingCodeBlock(response.content);
      lastStopReason = normalizeStopReason(
        config.providerName,
        response.stopReason
      );

      resultRepo.updateTokens(
        chapterId,
        response.promptTokens,
        response.completionTokens
      );
      novelRepo.addTokens(
        novelId,
        response.promptTokens,
        response.completionTokens
      );

      // Auto-strip prompt leaks from regen result
      if (checkPromptLeaked(lastContent)) {
        lastContent = stripPromptLeak(lastContent);
      }

      // Re-check word count with new content
      newWords = countWords(lastContent);
    } catch (err) {
      // On regen error, log and accept what we have
      eventRepo.create({
        novelTaskId: novelId,
        eventType: "chapter_regen_error",
        chapterId,
        meta: { error: err instanceof Error ? err.message : String(err) },
      });
      break;
    }
  }

  // 7. Save successful result
  const wordDiffPct =
    origWords > 0 ? ((newWords - origWords) / origWords) * 100 : 0;
  resultRepo.updateBody(chapterId, lastContent, newWords, wordDiffPct);
  resultRepo.updateStatus(chapterId, "done");
  resultRepo.updateStopReason(chapterId, lastStopReason ?? "");

  // Quality flags
  const flags = detectQualityFlags(lastContent, config.rules);
  if (flags.length > 0) {
    resultRepo.setQualityFlags(chapterId, flags);
  }

  // Reset consecutive error count on success
  novelRepo.resetConsecutiveErrorCount(novelId);

  eventRepo.create({
    novelTaskId: novelId,
    eventType: "chapter_succeeded",
    chapterId,
    meta: { newWords, origWords, wordDiffPct },
  });
  novelRepo.incrementCounts(novelId, "done_count");

  // 8. Update rolling context (async, best-effort)
  try {
    const currentNovel = novelRepo.getById(novelId);
    if (currentNovel) {
      const ctx = parseRollingContext(currentNovel.rolling_context);

      // Update character states after each chapter
      const updatedStates = await extractCharacterStates(
        config.providerName,
        config.apiKey,
        config.model,
        ctx.characterStates,
        lastContent,
        config.customFetch
      );
      ctx.characterStates = updatedStates;

      // Generate plot summary every 10 chapters
      if ((chapter.idx + 1) % 10 === 0 && chapter.idx > 0) {
        const summary = await generatePlotSummary(
          config.providerName,
          config.apiKey,
          config.model,
          `第${chapter.idx - 8}~${chapter.idx + 1}章的主要内容：\n${lastContent.slice(0, 500)}`,
          config.customFetch
        );
        if (summary) {
          ctx.plotSummaries.push(`[第${chapter.idx - 8}-${chapter.idx + 1}章] ${summary}`);
        }
      }

      novelRepo.updateRollingContext(novelId, serializeRollingContext(ctx));
    }
  } catch (err) {
    console.error("[rolling-context] Update failed, continuing:", err);
  }

  return { outcome: "done" };
}
