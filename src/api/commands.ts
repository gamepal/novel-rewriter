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
