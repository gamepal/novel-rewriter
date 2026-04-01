import { describe, test, expect, beforeEach, afterEach } from "@jest/globals";
import { processChapter } from "./chapter-processor.js";
import type { ChapterProcessorConfig } from "./chapter-processor.js";
import { createDatabase } from "../db/index.js";
import { BatchRepo } from "../db/batch-repo.js";
import { NovelRepo } from "../db/novel-repo.js";
import { ChapterRepo } from "../db/chapter-repo.js";
import { ResultRepo } from "../db/result-repo.js";
import { EventRepo } from "../db/event-repo.js";
import { unlinkSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";
import type Database from "better-sqlite3";

const __dirname2 = dirname(fileURLToPath(import.meta.url));

let dbPath: string;
let db: Database.Database;
let novelId: string;
let chapterId: string;
let chapterRepo: ChapterRepo;
let resultRepo: ResultRepo;
let eventRepo: EventRepo;
let novelRepo: NovelRepo;

function mockFetchSuccess(content: string, stopReason = "stop") {
  return async (): Promise<Response> => {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { content }, finish_reason: stopReason }],
        usage: { prompt_tokens: 100, completion_tokens: 200 },
        model: "deepseek-chat",
      }),
      headers: new Headers(),
    } as Response;
  };
}

function mockFetchError(status: number, message: string, type?: string) {
  return async (): Promise<Response> => {
    return {
      ok: false,
      status,
      json: async () => ({ error: { message, type } }),
      headers: new Headers(),
    } as Response;
  };
}

const baseConfig: ChapterProcessorConfig = {
  providerName: "deepseek",
  apiKey: "test-key",
  model: "deepseek-chat",
  maxTokens: 8192,
  level: "medium",
  keepWordCount: true,
  keepPlot: true,
  keepStyle: true,
  rules: [{ from: "张三", to: "李四" }],
};

beforeEach(() => {
  dbPath = resolve(__dirname2, `../../test-${randomUUID()}.db`);
  db = createDatabase(dbPath);
  const batchRepo = new BatchRepo(db);
  novelRepo = new NovelRepo(db);
  chapterRepo = new ChapterRepo(db);
  resultRepo = new ResultRepo(db);
  eventRepo = new EventRepo(db);

  const batch = batchRepo.create(1);
  const novel = novelRepo.create({ batchId: batch.id, origTitle: "test" });
  novelId = novel.id;
  const ch = chapterRepo.create({
    novelId,
    idx: 0,
    origTitle: "第一章 张三出场",
    origBody: "张三走在大路上，天色渐暗。他心想今天的冒险才刚刚开始。",
    origWords: 24,
  });
  chapterId = ch.chapter_id;
});

afterEach(() => {
  db.close();
  for (const suffix of ["", "-wal", "-shm"]) {
    const f = dbPath + suffix;
    if (existsSync(f)) unlinkSync(f);
  }
});

describe("processChapter integration", () => {
  test("successful processing: preprocess → API → validate → save", async () => {
    const rewrittenText = "　　李四走在大路上，天色渐暗。他心想今天的旅程才刚刚开始。";
    const result = await processChapter(db, novelId, chapterId, {
      ...baseConfig,
      customFetch: mockFetchSuccess(rewrittenText) as any,
    });

    expect(result.outcome).toBe("done");

    // Check preprocessing happened
    const chapter = chapterRepo.getById(chapterId)!;
    expect(chapter.preprocessed_title).toBe("第一章 李四出场");
    expect(chapter.preprocessed_body).toContain("李四");

    // Check result saved
    const savedResult = resultRepo.getById(chapterId)!;
    expect(savedResult.status).toBe("done");
    expect(savedResult.new_body).toBe(rewrittenText);
    expect(savedResult.new_words).toBeGreaterThan(0);
    expect(savedResult.prompt_tokens).toBe(100);
    expect(savedResult.completion_tokens).toBe(200);

    // Check event logged
    const events = eventRepo.listByChapter(chapterId);
    expect(events.some((e) => e.event_type === "chapter_started")).toBe(true);
    expect(events.some((e) => e.event_type === "chapter_succeeded")).toBe(true);

    // Check novel counts updated
    const novel = novelRepo.getById(novelId)!;
    expect(novel.done_count).toBe(1);
    expect(novel.total_prompt_tokens).toBe(100);
    expect(novel.total_completion_tokens).toBe(200);
  });

  test("empty chapter body → skipped", async () => {
    const emptyCh = chapterRepo.create({
      novelId,
      idx: 1,
      origTitle: "Empty",
      origBody: "",
      origWords: 0,
    });

    const result = await processChapter(db, novelId, emptyCh.chapter_id, {
      ...baseConfig,
      customFetch: mockFetchSuccess("should not be called") as any,
    });

    expect(result.outcome).toBe("skipped");
    const savedResult = resultRepo.getById(emptyCh.chapter_id)!;
    expect(savedResult.status).toBe("skipped");
  });

  test("existing terminal result → skipped", async () => {
    resultRepo.create({ chapterId, novelId });
    resultRepo.updateStatus(chapterId, "done");
    resultRepo.updateBody(chapterId, "already done", 10, 0);

    const result = await processChapter(db, novelId, chapterId, {
      ...baseConfig,
      customFetch: mockFetchSuccess("should not be called") as any,
    });

    expect(result.outcome).toBe("skipped");
  });

  test("max_tokens stop reason → error", async () => {
    const result = await processChapter(db, novelId, chapterId, {
      ...baseConfig,
      customFetch: mockFetchSuccess("partial content", "length") as any,
    });

    expect(result.outcome).toBe("error");
    expect((result as any).reason).toContain("截断");

    const savedResult = resultRepo.getById(chapterId)!;
    expect(savedResult.status).toBe("error");
    expect(savedResult.failure_type).toBe("max_tokens");
  });

  test("API 429 → paused", async () => {
    const result = await processChapter(db, novelId, chapterId, {
      ...baseConfig,
      customFetch: mockFetchError(429, "rate limited", "rate_limit_error") as any,
    });

    expect(result.outcome).toBe("paused");
  });

  test("API 401 → paused_auth", async () => {
    const result = await processChapter(db, novelId, chapterId, {
      ...baseConfig,
      customFetch: mockFetchError(401, "Invalid API key") as any,
    });

    expect(result.outcome).toBe("paused");
    expect((result as any).status).toBe("paused_auth");
  });

  test("name leak triggers regen, exhausted → review_final with flags", async () => {
    // Return text that contains original name (张三 → should be 李四)
    // Quality gate will trigger regen, mock always returns same → exhausted → review_final
    const leakyText = "　　李四走在路上，但张三也在。" + "x".repeat(20);
    const result = await processChapter(db, novelId, chapterId, {
      ...baseConfig,
      customFetch: mockFetchSuccess(leakyText) as any,
    });

    expect(result.outcome).toBe("review_final");
    const savedResult = resultRepo.getById(chapterId)!;
    expect(savedResult.status).toBe("review_final");
    const flags = JSON.parse(savedResult.quality_flags);
    expect(flags).toContain("original_name_leaked");
  });

  test("hard replacement applied to title", async () => {
    const result = await processChapter(db, novelId, chapterId, {
      ...baseConfig,
      customFetch: mockFetchSuccess("　　改写后的内容") as any,
    });

    const chapter = chapterRepo.getById(chapterId)!;
    expect(chapter.preprocessed_title).toBe("第一章 李四出场");
    // Original title should still have 张三
    expect(chapter.orig_title).toBe("第一章 张三出场");
  });
});
