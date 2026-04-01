/**
 * Batch serial scheduler per PRD.
 * Processes novels within a batch strictly serially (no cross-book interleaving).
 * Within a novel, processes chapters in order.
 */

import type Database from "better-sqlite3";
import type { ChapterProcessorConfig, ProcessResult } from "./chapter-processor.js";
import { processChapter } from "./chapter-processor.js";
import { BatchRepo } from "../db/batch-repo.js";
import { NovelRepo } from "../db/novel-repo.js";
import { ChapterRepo } from "../db/chapter-repo.js";
import { ResultRepo } from "../db/result-repo.js";
import { EventRepo } from "../db/event-repo.js";
import { validateNovelTransition } from "../state/novel-state-machine.js";
import type { NovelStatus } from "../db/novel-repo.js";

export interface BatchSchedulerCallbacks {
  onNovelStart?: (novelId: string) => void;
  onNovelEnd?: (novelId: string, status: NovelStatus) => void;
  onChapterDone?: (novelId: string, chapterId: string, result: ProcessResult) => void;
  onBatchComplete?: (batchId: string) => void;
  onPause?: (novelId: string, status: NovelStatus) => void;
}

/** Signal to stop processing */
let stopRequested = false;
/** Track active batch to prevent double-processing */
let activeBatchId: string | null = null;

export function requestStop() {
  stopRequested = true;
}

export function resetStop() {
  stopRequested = false;
}

export function isProcessing(): boolean {
  return activeBatchId !== null;
}

export function getActiveBatchId(): string | null {
  return activeBatchId;
}

/**
 * Process a batch of novels serially.
 */
export async function processBatch(
  db: Database.Database,
  batchId: string,
  configBuilder: (novelId: string) => ChapterProcessorConfig,
  callbacks?: BatchSchedulerCallbacks
): Promise<void> {
  const batchRepo = new BatchRepo(db);
  const novelRepo = new NovelRepo(db);
  const chapterRepo = new ChapterRepo(db);
  const eventRepo = new EventRepo(db);
  const resultRepo = new ResultRepo(db);

  if (activeBatchId === batchId) {
    throw new Error(`Batch ${batchId} is already being processed`);
  }

  resetStop();
  activeBatchId = batchId;

  try {

  const batch = batchRepo.getById(batchId);
  if (!batch) throw new Error(`Batch ${batchId} not found`);

  const novels = novelRepo.listByBatch(batchId);

  for (let i = 0; i < novels.length; i++) {
    const novel = novels[i];

    // Skip novels that are already done or stopped
    if (novel.status === "done" || novel.status === "stopped") {
      continue;
    }

    // Skip novels that are not in a startable state
    if (novel.status !== "queued" && novel.status !== "processing" && novel.status !== "reprocessing") {
      continue;
    }

    // Start processing this novel
    if (novel.status === "queued") {
      novelRepo.updateStatus(novel.id, "processing");
    }

    callbacks?.onNovelStart?.(novel.id);
    batchRepo.updateCurrentIndex(batchId, i);

    const chapters = chapterRepo.listByNovel(novel.id);
    const config = configBuilder(novel.id);

    let consecutiveErrors = 0;
    let novelPaused = false;

    for (const chapter of chapters) {
      // Pre-check token budget before processing
      const preCheckNovel = novelRepo.getById(novel.id);
      if (
        preCheckNovel?.token_budget &&
        preCheckNovel.total_prompt_tokens + preCheckNovel.total_completion_tokens >=
          preCheckNovel.token_budget
      ) {
        novelRepo.updateStatus(novel.id, "paused_budget");
        eventRepo.create({
          novelTaskId: novel.id,
          eventType: "novel_paused",
          meta: {
            reason: "budget_exceeded_precheck",
            totalTokens:
              preCheckNovel.total_prompt_tokens +
              preCheckNovel.total_completion_tokens,
            budget: preCheckNovel.token_budget,
          },
        });
        callbacks?.onPause?.(novel.id, "paused_budget");
        novelPaused = true;
        break;
      }

      // Check stop request — stop current novel but continue batch
      if (stopRequested) {
        novelRepo.updateStatus(novel.id, "stopping");
        novelRepo.updateStatus(novel.id, "stopped");
        eventRepo.create({
          novelTaskId: novel.id,
          eventType: "novel_stopped",
        });
        callbacks?.onNovelEnd?.(novel.id, "stopped");
        resetStop(); // Reset so next novel can proceed
        novelPaused = true; // Skip the "done" logic below
        break; // Break chapter loop, continue to next novel
      }

      // Process the chapter
      const result = await processChapter(db, novel.id, chapter.chapter_id, config);

      callbacks?.onChapterDone?.(novel.id, chapter.chapter_id, result);

      // Handle pause signals
      if (result.outcome === "paused") {
        const pauseStatus = ("status" in result ? result.status : "paused_error") as NovelStatus;
        try {
          const currentNovel = novelRepo.getById(novel.id);
          if (!currentNovel) break;
          validateNovelTransition(currentNovel.status, pauseStatus);
          novelRepo.updateStatus(novel.id, pauseStatus);
        } catch {
          // If transition invalid, try paused_error as fallback
          novelRepo.updateStatus(novel.id, "paused_error");
        }
        eventRepo.create({
          novelTaskId: novel.id,
          eventType: "novel_paused",
          meta: { status: pauseStatus },
        });
        callbacks?.onPause?.(novel.id, pauseStatus);
        novelPaused = true;
        break;
      }

      // Track consecutive errors for circuit breaker
      if (result.outcome === "error") {
        consecutiveErrors++;
        const count = novelRepo.incrementConsecutiveErrorCount(novel.id);

        // Circuit breaker: 5 consecutive errors
        if (count >= 5) {
          novelRepo.updateStatus(novel.id, "paused_error");
          eventRepo.create({
            novelTaskId: novel.id,
            eventType: "novel_paused",
            meta: { reason: "consecutive_errors", count },
          });
          callbacks?.onPause?.(novel.id, "paused_error");
          novelPaused = true;
          break;
        }
      } else if (result.outcome === "done" || result.outcome === "review" || result.outcome === "skipped") {
        consecutiveErrors = 0;
        novelRepo.resetConsecutiveErrorCount(novel.id);
      }

      // Check token budget
      const updatedNovel = novelRepo.getById(novel.id);
      if (!updatedNovel) break;
      if (
        updatedNovel.token_budget &&
        updatedNovel.total_prompt_tokens + updatedNovel.total_completion_tokens >=
          updatedNovel.token_budget
      ) {
        novelRepo.updateStatus(novel.id, "paused_budget");
        eventRepo.create({
          novelTaskId: novel.id,
          eventType: "novel_paused",
          meta: {
            reason: "budget_exceeded",
            totalTokens:
              updatedNovel.total_prompt_tokens +
              updatedNovel.total_completion_tokens,
            budget: updatedNovel.token_budget,
          },
        });
        callbacks?.onPause?.(novel.id, "paused_budget");
        novelPaused = true;
        break;
      }
    }

    if (!novelPaused) {
      // Novel completed
      novelRepo.updateStatus(novel.id, "done");
      eventRepo.create({
        novelTaskId: novel.id,
        eventType: "novel_completed",
      });
      callbacks?.onNovelEnd?.(novel.id, "done");
    }

    // After novel ends (done/stopped), advance batch currentIndex
    // and push next queued novel to processing (BUG #2 fix)
    batchRepo.updateCurrentIndex(batchId, i);
    if (i + 1 < novels.length) {
      const nextNovel = novelRepo.getById(novels[i + 1].id);
      if (nextNovel && nextNovel.status === "queued") {
        novelRepo.updateStatus(nextNovel.id, "processing");
      }
    }
  }

  callbacks?.onBatchComplete?.(batchId);

  } catch (err) {
    console.error("[batch-scheduler] Batch processing error:", err);
    throw err;
  } finally {
    activeBatchId = null;
  }
}
