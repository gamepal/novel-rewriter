/**
 * Batch scheduler per PRD v4.6.
 * - Single novel: chapters strictly serial (quality-first, no chapter concurrency)
 * - Batch: novels run concurrently (default 5, configurable 1-5)
 * - Each novel is an independent serial pipeline
 */

import type Database from "better-sqlite3";
import type { ChapterProcessorConfig, ProcessResult } from "./chapter-processor.js";
import { processChapter } from "./chapter-processor.js";
import { BatchRepo } from "../db/batch-repo.js";
import { NovelRepo } from "../db/novel-repo.js";
import { ChapterRepo } from "../db/chapter-repo.js";
import { ResultRepo } from "../db/result-repo.js";
import { EventRepo } from "../db/event-repo.js";
import { generateSnapshotContent, getSnapshotFilename } from "../export/txt-export.js";
import { writeFileSync, existsSync, mkdirSync } from "fs";
import { resolve, dirname } from "path";
import { validateNovelTransition } from "../state/novel-state-machine.js";
import type { NovelStatus } from "../db/novel-repo.js";

export interface BatchSchedulerCallbacks {
  onNovelStart?: (novelId: string) => void;
  onNovelEnd?: (novelId: string, status: NovelStatus) => void;
  onChapterStart?: (novelId: string, chapterId: string) => void;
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
 * Process a single novel's chapters strictly serially.
 * Returns the novel's final status.
 */
async function processNovelSerial(
  db: Database.Database,
  novelId: string,
  batchId: string,
  config: ChapterProcessorConfig,
  callbacks?: BatchSchedulerCallbacks
): Promise<NovelStatus> {
  const novelRepo = new NovelRepo(db);
  const chapterRepo = new ChapterRepo(db);
  const eventRepo = new EventRepo(db);
  const resultRepo = new ResultRepo(db);

  const novel = novelRepo.getById(novelId);
  if (!novel) return "stopped";

  // Start processing
  if (novel.status === "queued") {
    novelRepo.updateStatus(novelId, "processing");
  }

  callbacks?.onNovelStart?.(novelId);

  const chapters = chapterRepo.listByNovel(novelId);

  for (const chapter of chapters) {
    // Pre-check token budget
    const preCheckNovel = novelRepo.getById(novelId);
    if (
      preCheckNovel?.token_budget &&
      preCheckNovel.total_prompt_tokens + preCheckNovel.total_completion_tokens >=
        preCheckNovel.token_budget
    ) {
      novelRepo.updateStatus(novelId, "paused_budget");
      eventRepo.create({
        novelTaskId: novelId,
        eventType: "novel_paused",
        meta: {
          reason: "budget_exceeded_precheck",
          totalTokens:
            preCheckNovel.total_prompt_tokens +
            preCheckNovel.total_completion_tokens,
          budget: preCheckNovel.token_budget,
        },
      });
      callbacks?.onPause?.(novelId, "paused_budget");
      return "paused_budget";
    }

    // Check stop request — stop this novel but allow batch to continue others
    if (stopRequested) {
      stopRequested = false; // Reset so other novels in batch can proceed
      novelRepo.updateStatus(novelId, "stopping");
      novelRepo.updateStatus(novelId, "stopped");
      eventRepo.create({
        novelTaskId: novelId,
        eventType: "novel_stopped",
      });
      callbacks?.onNovelEnd?.(novelId, "stopped");
      return "stopped";
    }

    // Check if novel was externally paused (e.g., user pause)
    const currentNovel = novelRepo.getById(novelId);
    if (currentNovel && currentNovel.status.startsWith("paused_")) {
      callbacks?.onPause?.(novelId, currentNovel.status as NovelStatus);
      return currentNovel.status as NovelStatus;
    }

    // Notify chapter start
    callbacks?.onChapterStart?.(novelId, chapter.chapter_id);

    // Process the chapter
    const result = await processChapter(db, novelId, chapter.chapter_id, config);
    callbacks?.onChapterDone?.(novelId, chapter.chapter_id, result);

    // Auto-generate snapshot every 50 chapters
    const completedIdx = chapter.idx + 1; // 1-based count
    if (completedIdx > 0 && completedIdx % 50 === 0 && config.dataDir) {
      try {
        const snapshotDir = resolve(config.dataDir, "snapshots");
        if (!existsSync(snapshotDir)) mkdirSync(snapshotDir, { recursive: true });
        const startIdx = completedIdx - 50;
        const content = generateSnapshotContent(db, novelId, startIdx, completedIdx);
        const filename = getSnapshotFilename(db, novelId, startIdx, completedIdx);
        writeFileSync(resolve(snapshotDir, filename), content, "utf-8");
        console.error(`[snapshot] Generated: ${filename}`);
      } catch (err) {
        console.error(`[snapshot] Failed to generate snapshot:`, err);
      }
    }

    // Handle pause signals
    if (result.outcome === "paused") {
      const pauseStatus = ("status" in result ? result.status : "paused_error") as NovelStatus;
      try {
        const cn = novelRepo.getById(novelId);
        if (!cn) return "stopped";
        validateNovelTransition(cn.status, pauseStatus);
        novelRepo.updateStatus(novelId, pauseStatus);
      } catch {
        novelRepo.updateStatus(novelId, "paused_error");
      }
      eventRepo.create({
        novelTaskId: novelId,
        eventType: "novel_paused",
        meta: { status: pauseStatus },
      });
      callbacks?.onPause?.(novelId, pauseStatus);
      return pauseStatus;
    }

    // Circuit breaker: consecutive errors
    if (result.outcome === "error") {
      const count = novelRepo.incrementConsecutiveErrorCount(novelId);
      if (count >= 5) {
        novelRepo.updateStatus(novelId, "paused_error");
        eventRepo.create({
          novelTaskId: novelId,
          eventType: "novel_paused",
          meta: { reason: "consecutive_errors", count },
        });
        callbacks?.onPause?.(novelId, "paused_error");
        return "paused_error";
      }
    } else if (result.outcome === "done" || result.outcome === "review_final" || result.outcome === "skipped") {
      novelRepo.resetConsecutiveErrorCount(novelId);
    }

    // Post-check token budget
    const updatedNovel = novelRepo.getById(novelId);
    if (!updatedNovel) return "stopped";
    if (
      updatedNovel.token_budget &&
      updatedNovel.total_prompt_tokens + updatedNovel.total_completion_tokens >=
        updatedNovel.token_budget
    ) {
      novelRepo.updateStatus(novelId, "paused_budget");
      eventRepo.create({
        novelTaskId: novelId,
        eventType: "novel_paused",
        meta: {
          reason: "budget_exceeded",
          totalTokens:
            updatedNovel.total_prompt_tokens +
            updatedNovel.total_completion_tokens,
          budget: updatedNovel.token_budget,
        },
      });
      callbacks?.onPause?.(novelId, "paused_budget");
      return "paused_budget";
    }
  }

  // All chapters done
  novelRepo.updateStatus(novelId, "done");
  eventRepo.create({
    novelTaskId: novelId,
    eventType: "novel_completed",
  });
  callbacks?.onNovelEnd?.(novelId, "done");
  return "done";
}

/**
 * Process a batch with concurrent novels.
 * @param batchConcurrency Max concurrent novels (1-5, default 5)
 */
export async function processBatch(
  db: Database.Database,
  batchId: string,
  configBuilder: (novelId: string) => ChapterProcessorConfig,
  callbacks?: BatchSchedulerCallbacks,
  batchConcurrency: number = 5
): Promise<void> {
  const batchRepo = new BatchRepo(db);
  const novelRepo = new NovelRepo(db);

  if (activeBatchId === batchId) {
    throw new Error(`Batch ${batchId} is already being processed`);
  }

  resetStop();
  activeBatchId = batchId;

  try {
    const batch = batchRepo.getById(batchId);
    if (!batch) throw new Error(`Batch ${batchId} not found`);

    const novels = novelRepo.listByBatch(batchId);
    const concurrency = Math.max(1, Math.min(5, batchConcurrency));

    // Filter novels that can be processed
    const processable = novels.filter(
      (n) => n.status === "queued" || n.status === "processing" || n.status === "reprocessing"
    );

    // Set all processable novels to processing immediately
    for (const novel of processable) {
      if (novel.status === "queued") {
        novelRepo.updateStatus(novel.id, "processing");
      }
    }

    console.error(`[batch-scheduler] Starting batch ${batchId}: ${processable.length} novels, concurrency=${concurrency}`);

    // Process novels concurrently with a pool
    const executing = new Set<Promise<void>>();

    for (const novel of processable) {
      const config = configBuilder(novel.id);
      console.error(`[batch-scheduler] Launching novel "${novel.new_title || novel.orig_title}" (${novel.id}), pool size=${executing.size + 1}`);

      const task = processNovelSerial(db, novel.id, batchId, config, callbacks)
        .then((status) => {
          // Update batch index based on completion order
          const allNovels = novelRepo.listByBatch(batchId);
          const idx = allNovels.findIndex((n) => n.id === novel.id);
          if (idx >= 0) {
            batchRepo.updateCurrentIndex(batchId, idx);
          }
        })
        .catch((err) => {
          console.error(`[batch-scheduler] Novel ${novel.id} error:`, err);
        });

      const wrappedTask = task.then(() => { executing.delete(wrappedTask); });
      executing.add(wrappedTask);

      // If pool is full, wait for one to finish
      if (executing.size >= concurrency) {
        await Promise.race(executing);
      }
    }

    // Wait for remaining tasks
    await Promise.all(executing);

    callbacks?.onBatchComplete?.(batchId);
  } catch (err) {
    console.error("[batch-scheduler] Batch processing error:", err);
    throw err;
  } finally {
    activeBatchId = null;
  }
}
