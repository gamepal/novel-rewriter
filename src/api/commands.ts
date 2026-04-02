/**
 * Frontend API layer for Tauri invoke commands.
 * These wrap @tauri-apps/api invoke calls to communicate with the sidecar.
 *
 * In the Tauri 2.x architecture:
 * - Frontend calls invoke() → Rust → spawns/communicates with Node.js sidecar
 * - Progress updates come via Tauri events (not WebSocket)
 */

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

// ---- Task Control Commands ----

export interface CreateBatchNovel {
  fileName: string;
  origTitle?: string;
  newTitle?: string;
  configSnapshot: object;
  tokenBudget?: number;
  chapters: Array<{ title: string; body: string; words: number }>;
}

export interface CreateBatchResult {
  batchId: string;
  novelIds: string[];
  novels: Array<{
    novelId: string;
    chapters: Array<{
      chapterId: string;
      idx: number;
      title: string;
      origWords: number;
    }>;
  }>;
}

export async function createBatch(
  novels: CreateBatchNovel[]
): Promise<CreateBatchResult> {
  return invoke("create_batch", { novels });
}

export interface ChapterDetail {
  chapterId: string;
  idx: number;
  title: string;
  origWords: number;
  newWords: number;
  status: string;
  qualityFlags: string[];
}

export interface ChapterContent {
  origBody: string;
  newBody: string;
  origWords: number;
  newWords: number;
  status: string;
}

export async function getChapterContent(
  chapterId: string
): Promise<ChapterContent> {
  return invoke("get_chapter_content", { chapterId });
}

export async function listNovelChapters(
  novelId: string
): Promise<ChapterDetail[]> {
  return invoke("list_novel_chapters", { novelId });
}

export async function startBatch(batchId: string): Promise<void> {
  return invoke("start_batch", { batchId });
}

export async function pauseNovel(novelId: string): Promise<void> {
  return invoke("pause_novel", { novelId });
}

export async function resumeNovel(novelId: string): Promise<void> {
  return invoke("resume_novel", { novelId });
}

export async function stopNovel(novelId: string): Promise<void> {
  return invoke("stop_novel", { novelId });
}

// ---- Resume Commands ----

export interface ResumableBatchNovel {
  novelId: string;
  title: string;
  status: string;
  totalChapters: number;
  doneCount: number;
  reviewFinalCount: number;
  errorCount: number;
  skippedCount: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
}

export interface ResumableBatch {
  batchId: string;
  createdAt: string;
  novels: ResumableBatchNovel[];
}

export async function listResumableBatches(): Promise<ResumableBatch[]> {
  return invoke("list_resumable_batches");
}

export async function dismissBatch(batchId: string): Promise<void> {
  return invoke("dismiss_batch", { batchId });
}

// ---- File Import Commands ----

export async function importFile(filePath: string): Promise<{
  chapters: Array<{ title: string; body: string; words: number }>;
  totalWords: number;
  encoding: string;
}> {
  return invoke("import_file", { filePath });
}

// ---- Export Commands ----

export async function exportNovel(
  novelId: string,
  outputPath: string,
  mode: "all" | "done_only"
): Promise<void> {
  return invoke("export_novel", { novelId, outputPath, mode });
}

// ---- Config Commands ----

export async function getConfig(key: string): Promise<string | null> {
  return invoke("get_config", { key });
}

export async function setConfig(key: string, value: string): Promise<void> {
  return invoke("set_config", { key, value });
}

export async function getAllConfigMasked(): Promise<Record<string, string>> {
  return invoke("get_all_config_masked");
}

export async function testConnection(
  provider: string,
  apiKey: string
): Promise<{ success: boolean; error?: string }> {
  return invoke("test_connection", { provider, apiKey });
}

// ---- Progress Events ----

export interface ProgressEvent {
  novelId: string;
  chapterId?: string;
  eventType: string;
  data?: Record<string, unknown>;
}

export function onProgress(
  callback: (event: ProgressEvent) => void
): Promise<() => void> {
  return listen<ProgressEvent>("progress", (e) => callback(e.payload));
}

export interface NovelStatusEvent {
  novelId: string;
  status: string;
  message?: string;
}

export function onNovelStatus(
  callback: (event: NovelStatusEvent) => void
): Promise<() => void> {
  return listen<NovelStatusEvent>("novel-status", (e) => callback(e.payload));
}

export interface BatchNovelChangeEvent {
  batchId: string;
  novelId: string;
  novelTitle: string;
  currentIndex: number;
  totalNovels: number;
}

export function onBatchNovelChange(
  callback: (event: BatchNovelChangeEvent) => void
): Promise<() => void> {
  return listen<BatchNovelChangeEvent>("batch-novel-change", (e) =>
    callback(e.payload)
  );
}

export interface BatchErrorEvent {
  batchId: string;
  error: string;
}

export function onBatchError(
  callback: (event: BatchErrorEvent) => void
): Promise<() => void> {
  return listen<BatchErrorEvent>("batch-error", (e) => callback(e.payload));
}
