/**
 * IT-02 批次串行调度
 */
import { describe, test, expect, beforeEach, afterEach } from "@jest/globals";
import Database from "better-sqlite3";
import { randomUUID } from "crypto";
import { createDatabase } from "../../src/db/index.js";
import { BatchRepo } from "../../src/db/batch-repo.js";
import { NovelRepo } from "../../src/db/novel-repo.js";
import { ChapterRepo } from "../../src/db/chapter-repo.js";
import { ResultRepo } from "../../src/db/result-repo.js";
import { ConfigRepo } from "../../src/db/config-repo.js";
import { processBatch, resetStop, requestStop } from "../../src/api/batch-scheduler.js";
import type { ChapterProcessorConfig } from "../../src/api/chapter-processor.js";
import { unlinkSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname2 = dirname(fileURLToPath(import.meta.url));

let db: Database.Database;
let dbPath: string;
let batchRepo: BatchRepo;
let novelRepo: NovelRepo;
let chapterRepo: ChapterRepo;
let resultRepo: ResultRepo;

beforeEach(() => {
  dbPath = resolve(__dirname2, `../../test-bs-${randomUUID()}.db`);
  db = createDatabase(dbPath);
  batchRepo = new BatchRepo(db);
  novelRepo = new NovelRepo(db);
  chapterRepo = new ChapterRepo(db);
  resultRepo = new ResultRepo(db);
  resetStop();
});

afterEach(() => {
  db.close();
  for (const suffix of ["", "-wal", "-shm"]) {
    const f = dbPath + suffix;
    if (existsSync(f)) unlinkSync(f);
  }
});

function createBatchWithBooks(bookCount: number, chaptersPerBook: number) {
  const batch = batchRepo.create(bookCount);
  const novels = [];
  for (let i = 0; i < bookCount; i++) {
    const novel = novelRepo.create({
      batchId: batch.id,
      origTitle: `Book${String.fromCharCode(65 + i)}`,
      sortOrder: i,
      configSnapshot: { provider: "deepseek", model: "deepseek-chat", level: "medium" },
    });
    novelRepo.updateTotalChapters(novel.id, chaptersPerBook);
    const chapters = [];
    for (let j = 0; j < chaptersPerBook; j++) {
      const ch = chapterRepo.create({
        novelId: novel.id,
        idx: j,
        origTitle: `第${j + 1}章`,
        origBody: `正文内容第${j + 1}章，有足够长的文本来测试。`,
        origWords: 15,
      });
      resultRepo.create({ chapterId: ch.chapter_id, novelId: novel.id });
      chapters.push(ch);
    }
    novels.push({ novel, chapters });
  }
  return { batch, novels };
}

// Mock config builder that provides a mock fetch
function mockConfigBuilder(_novelId: string): ChapterProcessorConfig {
  return {
    providerName: "deepseek",
    apiKey: "sk-test",
    model: "deepseek-chat",
    maxTokens: 8192,
    level: "medium",
    keepWordCount: true,
    keepPlot: true,
    keepStyle: true,
    rules: [],
    cacheControl: false,
    customFetch: async (_url: any, _opts: any) => {
      return new Response(
        JSON.stringify({
          choices: [{
            message: { content: "改写后的文本内容，有足够长度。" },
            finish_reason: "stop",
          }],
          usage: { prompt_tokens: 100, completion_tokens: 50 },
          model: "deepseek-chat",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    },
  };
}

describe("IT-02 批次串行调度", () => {
  test("TC-IT-02-01 批次内按书串行处理", async () => {
    const { batch, novels } = createBatchWithBooks(2, 2);
    const processingOrder: string[] = [];

    await processBatch(db, batch.id, mockConfigBuilder, {
      onNovelStart: (novelId) => processingOrder.push(`start:${novelId}`),
      onNovelEnd: (novelId) => processingOrder.push(`end:${novelId}`),
    });

    // BookA should start and end before BookB starts
    const startA = processingOrder.indexOf(`start:${novels[0].novel.id}`);
    const endA = processingOrder.indexOf(`end:${novels[0].novel.id}`);
    const startB = processingOrder.indexOf(`start:${novels[1].novel.id}`);
    expect(startA).toBeLessThan(endA);
    expect(endA).toBeLessThan(startB);
  }, 30000);

  test("TC-IT-02-02 单本完成后自动开始下一本", async () => {
    const { batch, novels } = createBatchWithBooks(2, 1);

    await processBatch(db, batch.id, mockConfigBuilder);

    const bookA = novelRepo.getById(novels[0].novel.id);
    const bookB = novelRepo.getById(novels[1].novel.id);
    expect(bookA?.status).toBe("done");
    expect(bookB?.status).toBe("done");
  }, 30000);

  test("TC-IT-02-03 断点续传 - 已完成章节不重复处理", async () => {
    const { batch, novels } = createBatchWithBooks(1, 3);
    const novelId = novels[0].novel.id;
    const chapters = novels[0].chapters;

    // Simulate: first 2 chapters already done
    resultRepo.updateStatus(chapters[0].chapter_id, "done");
    resultRepo.updateBody(chapters[0].chapter_id, "已完成内容1", 6, 0);
    resultRepo.updateStatus(chapters[1].chapter_id, "done");
    resultRepo.updateBody(chapters[1].chapter_id, "已完成内容2", 6, 0);

    let apiCallCount = 0;
    const countingConfig = (_id: string): ChapterProcessorConfig => ({
      ...mockConfigBuilder(_id),
      customFetch: async () => {
        apiCallCount++;
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "新改写内容" }, finish_reason: "stop" }],
            usage: { prompt_tokens: 50, completion_tokens: 30 },
            model: "deepseek-chat",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      },
    });

    await processBatch(db, batch.id, countingConfig);

    // Only 1 chapter should have been processed (the pending one)
    expect(apiCallCount).toBe(1);
    // First 2 remain done
    expect(resultRepo.getById(chapters[0].chapter_id)?.status).toBe("done");
    expect(resultRepo.getById(chapters[1].chapter_id)?.status).toBe("done");
  }, 30000);

  test("TC-IT-02-04 paused_auth 暂停当前本，批次继续处理下一本", async () => {
    const { batch, novels } = createBatchWithBooks(2, 1);

    // Mock that returns 401 for BookA only
    const errorConfig = (novelId: string): ChapterProcessorConfig => ({
      ...mockConfigBuilder(novelId),
      customFetch: async () => {
        if (novelId === novels[0].novel.id) {
          return new Response(
            JSON.stringify({ error: { message: "Unauthorized", type: "authentication_error" } }),
            { status: 401, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "改写结果" }, finish_reason: "stop" }],
            usage: { prompt_tokens: 50, completion_tokens: 30 },
            model: "deepseek-chat",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      },
    });

    await processBatch(db, batch.id, errorConfig);

    const bookA = novelRepo.getById(novels[0].novel.id);
    const bookB = novelRepo.getById(novels[1].novel.id);

    // BookA should be paused (auth error)
    expect(bookA?.status).toMatch(/^paused_/);
    // BookB processed successfully (batch continues past paused books)
    expect(bookB?.status).toBe("done");
  }, 30000);

  test("TC-IT-02-05 paused_budget 暂停当前本", async () => {
    const { batch, novels } = createBatchWithBooks(1, 2);
    const novelId = novels[0].novel.id;

    // Set token budget already exceeded (pre-check will catch it)
    novelRepo.updateTokenBudget(novelId, 10);
    novelRepo.addTokens(novelId, 6, 6); // 12 > 10, pre-check triggers

    await processBatch(db, batch.id, mockConfigBuilder);

    const bookA = novelRepo.getById(novelId);
    expect(bookA?.status).toBe("paused_budget");
  }, 30000);
});
