/**
 * 墨工坊 Sidecar 入口
 * Node.js 后端进程：任务队列、AI API 调用、SQLite 读写
 *
 * IPC protocol: JSON lines over stdin/stdout.
 * Each line is a JSON object with { id, method, params }.
 * Responses are { id, result } or { id, error }.
 */

import { resolve, dirname } from "path";
import { createDatabase } from "./db/index.js";
import { healGhostStates } from "./state/ghost-healer.js";
import { NovelRepo } from "./db/novel-repo.js";
import { BatchRepo } from "./db/batch-repo.js";
import { ChapterRepo } from "./db/chapter-repo.js";
import { ResultRepo } from "./db/result-repo.js";
import { ConfigRepo } from "./db/config-repo.js";
import { EventRepo } from "./db/event-repo.js";
import { parseTxtNovel } from "./text/txt-parser.js";
import { generateExportContent, getExportFilename } from "./export/txt-export.js";
import { processBatch, requestStop, getActiveBatchId } from "./api/batch-scheduler.js";
import type { ChapterProcessorConfig } from "./api/chapter-processor.js";
import type { ProviderName } from "./api/types.js";
import { readFileSync, writeFileSync } from "fs";
import { createInterface } from "readline";

// Setup proxy support: Node.js native fetch doesn't read HTTP_PROXY env vars
// Use undici ProxyAgent + setGlobalDispatcher to route through system proxy
const proxyUrl = process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.https_proxy || process.env.http_proxy || process.env.ALL_PROXY;
if (proxyUrl) {
  try {
    const { ProxyAgent, setGlobalDispatcher } = await import("undici");
    setGlobalDispatcher(new ProxyAgent(proxyUrl));
    console.error(`[sidecar] 已配置代理: ${proxyUrl}`);
  } catch (err) {
    console.error(`[sidecar] 代理配置失败: ${err}`);
  }
} else {
  console.error("[sidecar] 未检测到系统代理");
}

// Determine DB path from env or default to app data
const DB_PATH = process.env.INK_DB_PATH ?? resolve(process.cwd(), "data", "ink-workshop.db");
const DATA_DIR = dirname(DB_PATH);

console.error("[sidecar] 墨工坊 sidecar starting...");
console.error(`[sidecar] DB path: ${DB_PATH}`);

// Initialize database
const db = createDatabase(DB_PATH);

// Heal ghost states on startup
const healResult = healGhostStates(db);
if (healResult.novelsReset > 0 || healResult.resultsReset > 0) {
  console.error(
    `[sidecar] Ghost healer: reset ${healResult.novelsReset} novels, ${healResult.resultsReset} results`
  );
}

// Start health check
import { startHealthCheck } from "./api/health-check.js";
const stopHealthCheck = startHealthCheck(db, 60_000, (status) => {
  if (status.errors.length > 0) {
    console.error(`[health-check] Issues: ${status.errors.join(", ")}`);
    emit("health-check", status);
  }
});

// Initialize repositories
const batchRepo = new BatchRepo(db);
const novelRepo = new NovelRepo(db);
const chapterRepo = new ChapterRepo(db);
const resultRepo = new ResultRepo(db);
const configRepo = new ConfigRepo(db);
const eventRepo = new EventRepo(db);

/** Shared config builder for batch processing */
function buildConfigForNovel(novelId: string): ChapterProcessorConfig {
  const novel = novelRepo.getById(novelId);
  const config = novel?.config_snapshot ? JSON.parse(novel.config_snapshot) : {};
  const providerName = config.provider ?? "deepseek";
  const apiKey = configRepo.getProviderApiKey(providerName) ?? "";
  console.error(`[sidecar] buildConfig: provider=${providerName}, model=${config.model}, apiKey=${apiKey ? apiKey.slice(0,6) + "****" : "EMPTY"}`);
  console.error(`[sidecar] config_snapshot keys: ${JSON.stringify(Object.keys(config))}`);
  console.error(`[sidecar] all config keys: ${JSON.stringify(configRepo.listKeys())}`);
  return {
    providerName: providerName as ProviderName,
    apiKey,
    model: config.model ?? "",
    maxTokens: config.maxTokens ?? 8192,
    level: config.level ?? "medium",
    keepWordCount: config.keepWordCount ?? true,
    keepPlot: config.keepPlot ?? true,
    keepStyle: config.keepStyle ?? true,
    rules: config.rules ?? [],
    preprocessedSynopsis: config.preprocessedSynopsis,
    dataDir: DATA_DIR,
  };
}

/**
 * Send a JSON response to stdout (Tauri reads this).
 */
function respond(id: string, result: unknown): void {
  const msg = JSON.stringify({ id, result });
  process.stdout.write(msg + "\n");
}

function respondError(id: string, error: string): void {
  const msg = JSON.stringify({ id, error });
  process.stdout.write(msg + "\n");
}

/**
 * Send an event/notification to stdout (not in response to a request).
 */
function emit(event: string, data: unknown): void {
  const msg = JSON.stringify({ event, data });
  process.stdout.write(msg + "\n");
}

/** Shared batch callbacks for progress/status events */
const batchCallbacks = {
  onNovelStart: (novelId: string) => {
    const novel = novelRepo.getById(novelId);
    if (!novel) return;
    const batch = batchRepo.getById(novel.batch_id);
    const novels = novelRepo.listByBatch(novel.batch_id);
    const currentIndex = novels.findIndex((n) => n.id === novelId);
    emit("batch-novel-change", {
      batchId: novel.batch_id,
      novelId,
      novelTitle: novel.new_title || novel.orig_title,
      currentIndex,
      totalNovels: batch?.total_novels ?? novels.length,
    });
  },
  onChapterStart: (novelId: string, chapterId: string) => {
    emit("progress", {
      novelId,
      chapterId,
      eventType: "chapter_start",
      data: { status: "processing" },
    });
  },
  onChapterDone: (novelId: string, chapterId: string, result: import("./api/chapter-processor.js").ProcessResult) => {
    const updatedNovel = novelRepo.getById(novelId);
    const chResult = resultRepo.getById(chapterId);
    let flags: string[] = [];
    try { flags = JSON.parse(chResult?.quality_flags ?? "[]"); } catch { /* ignore */ }
    emit("progress", {
      novelId,
      chapterId,
      eventType: "chapter_done",
      data: {
        outcome: result.outcome,
        status: chResult?.status ?? "pending",
        newWords: chResult?.new_words ?? 0,
        qualityFlags: flags,
        totalPromptTokens: updatedNovel?.total_prompt_tokens ?? 0,
        totalCompletionTokens: updatedNovel?.total_completion_tokens ?? 0,
      },
    });
  },
  onNovelEnd: (novelId: string, status: string) => {
    emit("novel-status", { novelId, status });
  },
  onPause: (novelId: string, status: string) => {
    emit("novel-status", { novelId, status });
  },
  onBatchComplete: (bId: string) => {
    emit("batch-complete", { batchId: bId });
  },
};

/**
 * Handle an IPC command.
 */
async function handleCommand(
  id: string,
  method: string,
  params: Record<string, unknown>
): Promise<void> {
  try {
    switch (method) {
      case "import_file": {
        const filePath = params.filePath as string;
        const content = readFileSync(filePath, "utf-8");
        const result = parseTxtNovel(content);
        respond(id, {
          chapters: result.chapters,
          totalWords: result.totalWords,
          encoding: "utf-8",
        });
        break;
      }

      case "get_config": {
        const key = params.key as string;
        const value = configRepo.get(key);
        respond(id, value ?? null);
        break;
      }

      case "set_config": {
        const key = params.key as string;
        const value = params.value as string;
        configRepo.set(key, value);
        respond(id, { ok: true });
        break;
      }

      case "get_all_config_masked": {
        respond(id, configRepo.getAllMasked());
        break;
      }

      case "test_connection": {
        const testProvider = params.provider as string;
        // Use provided key, or fall back to saved key for this provider
        const testApiKey = (params.apiKey as string) || configRepo.getProviderApiKey(testProvider) || "";
        if (!testApiKey) {
          respond(id, { success: false, error: "未配置 API Key，请先输入" });
          break;
        }
        try {
          const { callProvider } = await import("./api/provider.js");
          const { PROVIDERS: providerConfigs } = await import("./api/types.js");
          const providerConfig = providerConfigs[testProvider as ProviderName];
          const testModel = providerConfig?.models[0] ?? "";
          await callProvider(
            testProvider as ProviderName,
            testApiKey,
            {
              messages: [{ role: "user", content: "hi" }],
              model: testModel,
              maxTokens: 16,
              system: "Reply with OK.",
            }
          );
          respond(id, { success: true });
        } catch (err) {
          respond(id, {
            success: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
        break;
      }

      case "create_batch": {
        // Create a batch with novels and chapters in the database
        const createNovels = params.novels as Array<{
          fileName: string;
          origTitle?: string;
          newTitle?: string;
          configSnapshot: object;
          tokenBudget?: number;
          chapters: Array<{ title: string; body: string; words: number }>;
        }>;

        const batch = batchRepo.create(createNovels.length);
        const novelResults: Array<{
          novelId: string;
          chapters: Array<{ chapterId: string; idx: number; title: string; origWords: number }>;
        }> = [];

        for (let i = 0; i < createNovels.length; i++) {
          const n = createNovels[i];
          const novel = novelRepo.create({
            batchId: batch.id,
            origTitle: n.origTitle ?? n.fileName,
            newTitle: n.newTitle ?? n.fileName,
            sortOrder: i,
            tokenBudget: n.tokenBudget,
            configSnapshot: n.configSnapshot,
          });
          novelRepo.updateTotalChapters(novel.id, n.chapters.length);

          const chapterResults: Array<{ chapterId: string; idx: number; title: string; origWords: number }> = [];

          for (let j = 0; j < n.chapters.length; j++) {
            const ch = n.chapters[j];
            const chapter = chapterRepo.create({
              novelId: novel.id,
              idx: j,
              origTitle: ch.title,
              origBody: ch.body,
              origWords: ch.words,
            });
            resultRepo.create({
              chapterId: chapter.chapter_id,
              novelId: novel.id,
            });
            chapterResults.push({
              chapterId: chapter.chapter_id,
              idx: j,
              title: ch.title,
              origWords: ch.words,
            });
          }

          novelResults.push({ novelId: novel.id, chapters: chapterResults });
        }

        respond(id, {
          batchId: batch.id,
          novelIds: novelResults.map((n) => n.novelId),
          novels: novelResults,
        });
        break;
      }

      case "list_novel_chapters": {
        const listNovelId = params.novelId as string;
        const chaptersData = chapterRepo.listByNovel(listNovelId);
        const resultsData = resultRepo.listByNovel(listNovelId);
        const resultMap = new Map(resultsData.map((r) => [r.chapter_id, r]));

        const chapterList = chaptersData.map((ch) => {
          const result = resultMap.get(ch.chapter_id);
          return {
            chapterId: ch.chapter_id,
            idx: ch.idx,
            title: ch.orig_title,
            origWords: ch.orig_words,
            newWords: result?.new_words ?? 0,
            status: result?.status ?? "pending",
            qualityFlags: result ? (() => { try { return JSON.parse(result.quality_flags); } catch { return []; } })() : [],
          };
        });

        respond(id, chapterList);
        break;
      }

      case "get_chapter_content": {
        const contentChapterId = params.chapterId as string;
        const chapter = chapterRepo.getById(contentChapterId);
        const chResult = resultRepo.getById(contentChapterId);
        if (!chapter) {
          respondError(id, "Chapter not found");
          break;
        }
        respond(id, {
          origBody: chapter.preprocessed_body || chapter.orig_body,
          newBody: chResult?.new_body ?? "",
          origWords: chapter.orig_words,
          newWords: chResult?.new_words ?? 0,
          status: chResult?.status ?? "pending",
        });
        break;
      }

      case "start_batch": {
        const startBatchId = params.batchId as string;

        // If this batch is already being processed, skip
        if (getActiveBatchId() === startBatchId) {
          respond(id, { ok: true });
          break;
        }

        // Pre-flight: verify API key exists for the first novel's provider
        const batchNovels = novelRepo.listByBatch(startBatchId);
        if (batchNovels.length > 0) {
          const firstNovel = batchNovels[0];
          const firstConfig = firstNovel.config_snapshot ? JSON.parse(firstNovel.config_snapshot) : {};
          const batchProvider = firstConfig.provider ?? "deepseek";
          const batchKey = configRepo.getProviderApiKey(batchProvider);
          if (!batchKey) {
            respondError(id, `未找到 ${batchProvider} 的 API Key，请在系统设置中保存 Key 后重试`);
            break;
          }
        }

        // Resume paused novels so processBatch can pick them up
        for (const novel of batchNovels) {
          if (novel.status.startsWith("paused_")) {
            novelRepo.updateStatus(novel.id, "processing");
            eventRepo.create({ novelTaskId: novel.id, eventType: "novel_resumed" });
            emit("novel-status", { novelId: novel.id, status: "processing" });
          }
        }

        const batchConcurrency = Number(configRepo.get("batchConcurrency") ?? "5");
        processBatch(db, startBatchId, buildConfigForNovel, batchCallbacks, batchConcurrency)
          .catch((err) => {
            const msg = err instanceof Error ? err.message : String(err);
            console.error("[sidecar] Batch error:", msg);
            // Notify frontend about the batch error
            emit("batch-error", { batchId: startBatchId, error: msg });
          });
        respond(id, { ok: true });
        break;
      }

      case "pause_novel": {
        const novelId = params.novelId as string;
        const novel = novelRepo.getById(novelId);
        if (novel && novel.status === "processing") {
          novelRepo.updateStatus(novelId, "paused_user");
          eventRepo.create({
            novelTaskId: novelId,
            eventType: "novel_paused",
            meta: { reason: "user" },
          });
          emit("novel-status", { novelId, status: "paused_user" });
        }
        respond(id, { ok: true });
        break;
      }

      case "resume_novel": {
        const resumeNovelId = params.novelId as string;
        const resumeNovel = novelRepo.getById(resumeNovelId);
        if (resumeNovel && resumeNovel.status.startsWith("paused_")) {
          novelRepo.updateStatus(resumeNovelId, "processing");
          eventRepo.create({
            novelTaskId: resumeNovelId,
            eventType: "novel_resumed",
          });
          emit("novel-status", { novelId: resumeNovelId, status: "processing" });

          // Re-trigger batch processing if not already running
          if (!getActiveBatchId()) {
            const resumeConcurrency = Number(configRepo.get("batchConcurrency") ?? "5");
            processBatch(
              db,
              resumeNovel.batch_id,
              buildConfigForNovel,
              batchCallbacks,
              resumeConcurrency
            ).catch((err) => {
              console.error("[sidecar] Resume batch error:", err);
            });
          }
        }
        respond(id, { ok: true });
        break;
      }

      case "stop_novel": {
        const novelId = params.novelId as string;
        requestStop();
        const novel = novelRepo.getById(novelId);
        if (novel) {
          novelRepo.updateStatus(novelId, "stopping");
          emit("novel-status", { novelId, status: "stopping" });
        }
        respond(id, { ok: true });
        break;
      }

      case "export_novel": {
        const novelId = params.novelId as string;
        const outputPath = params.outputPath as string;
        const mode = (params.mode as "all" | "done_only") ?? "all";
        const content = generateExportContent(db, { novelId, mode });
        writeFileSync(outputPath, content, "utf-8");
        eventRepo.create({
          novelTaskId: novelId,
          eventType: "export_requested",
          meta: { mode, outputPath },
        });
        respond(id, { ok: true });
        break;
      }

      case "list_resumable_batches": {
        // Find batches that have at least one novel in a resumable state.
        // Deduplicate: if the same novel title appears in multiple batches,
        // only keep the most recent batch (listAll returns DESC by created_at).
        const allBatches = batchRepo.listAll();
        const seenTitles = new Set<string>();
        const resumable: Array<{
          batchId: string;
          createdAt: string;
          novels: Array<{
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
          }>;
        }> = [];

        for (const batch of allBatches) {
          const novels = novelRepo.listByBatch(batch.id);
          const hasResumable = novels.some(
            (n) => n.status === "queued" || n.status.startsWith("paused_")
          );
          if (!hasResumable) continue;

          // Skip batch if all its novel titles were already seen in a newer batch
          const novelTitles = novels.map((n) => n.new_title || n.orig_title);
          const allSeen = novelTitles.every((t) => seenTitles.has(t));
          if (allSeen) continue;

          // Mark titles as seen
          for (const t of novelTitles) seenTitles.add(t);

          resumable.push({
            batchId: batch.id,
            createdAt: batch.created_at,
            novels: novels.map((n) => ({
              novelId: n.id,
              title: n.new_title || n.orig_title,
              status: n.status,
              totalChapters: n.total_chapters,
              doneCount: n.done_count,
              reviewFinalCount: n.review_final_count,
              errorCount: n.error_count,
              skippedCount: n.skipped_count,
              totalPromptTokens: n.total_prompt_tokens,
              totalCompletionTokens: n.total_completion_tokens,
            })),
          });
        }
        respond(id, resumable);
        break;
      }

      case "dismiss_batch": {
        const dismissBatchId = params.batchId as string;
        const novels = novelRepo.listByBatch(dismissBatchId);
        for (const novel of novels) {
          if (novel.status === "queued" || novel.status.startsWith("paused_")) {
            novelRepo.updateStatus(novel.id, "stopped");
          }
        }
        respond(id, { ok: true });
        break;
      }

      default:
        respondError(id, `Unknown method: ${method}`);
    }
  } catch (err) {
    respondError(id, err instanceof Error ? err.message : String(err));
  }
}

// Read JSON lines from stdin
const rl = createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  try {
    const msg = JSON.parse(line);
    handleCommand(msg.id ?? "0", msg.method, msg.params ?? {});
  } catch (err) {
    console.error("[sidecar] Invalid message:", line);
  }
});

rl.on("close", () => {
  console.error("[sidecar] stdin closed, shutting down");
  db.close();
  process.exit(0);
});

console.error("[sidecar] Ready, listening on stdin");
