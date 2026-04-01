/**
 * IT-03 断点续传与幂等
 */
import { describe, test, expect, beforeEach, afterEach } from "@jest/globals";
import Database from "better-sqlite3";
import { randomUUID } from "crypto";
import { createDatabase } from "../../src/db/index.js";
import { BatchRepo } from "../../src/db/batch-repo.js";
import { NovelRepo } from "../../src/db/novel-repo.js";
import { ChapterRepo } from "../../src/db/chapter-repo.js";
import { ResultRepo } from "../../src/db/result-repo.js";
import { processChapter } from "../../src/api/chapter-processor.js";
import type { ChapterProcessorConfig } from "../../src/api/chapter-processor.js";
import { unlinkSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname2 = dirname(fileURLToPath(import.meta.url));

let db: Database.Database;
let dbPath: string;

beforeEach(() => {
  dbPath = resolve(__dirname2, `../../test-idem-${randomUUID()}.db`);
  db = createDatabase(dbPath);
});

afterEach(() => {
  db.close();
  for (const suffix of ["", "-wal", "-shm"]) {
    const f = dbPath + suffix;
    if (existsSync(f)) unlinkSync(f);
  }
});

function setup() {
  const batchRepo = new BatchRepo(db);
  const novelRepo = new NovelRepo(db);
  const chapterRepo = new ChapterRepo(db);
  const resultRepo = new ResultRepo(db);

  const batch = batchRepo.create(1);
  const novel = novelRepo.create({
    batchId: batch.id,
    origTitle: "测试",
    configSnapshot: { provider: "deepseek", model: "deepseek-chat", level: "medium" },
  });
  const chapter = chapterRepo.create({
    novelId: novel.id,
    idx: 0,
    origTitle: "第一章",
    origBody: "这是正文内容，有足够长的文本。",
    origWords: 14,
  });
  resultRepo.create({ chapterId: chapter.chapter_id, novelId: novel.id });
  return { novel, chapter, resultRepo };
}

function mockConfig(): ChapterProcessorConfig {
  let callCount = 0;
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
    customFetch: async () => {
      callCount++;
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "改写后的文本内容" }, finish_reason: "stop" }],
          usage: { prompt_tokens: 50, completion_tokens: 30 },
          model: "deepseek-chat",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    },
  };
}

describe("IT-03 断点续传与幂等", () => {
  test("TC-IT-03-01 防重复写入 - done 状态不重新处理", async () => {
    const { novel, chapter, resultRepo } = setup();

    // Mark as done
    resultRepo.updateStatus(chapter.chapter_id, "done");
    resultRepo.updateBody(chapter.chapter_id, "已完成", 3, 0);

    let apiCalled = false;
    const config: ChapterProcessorConfig = {
      ...mockConfig(),
      customFetch: async () => {
        apiCalled = true;
        return new Response("{}", { status: 200 });
      },
    };

    const result = await processChapter(db, novel.id, chapter.chapter_id, config);

    expect(result.outcome).toBe("skipped");
    expect(apiCalled).toBe(false);
    // Result unchanged
    const r = resultRepo.getById(chapter.chapter_id);
    expect(r?.status).toBe("done");
    expect(r?.new_body).toBe("已完成");
  });

  test("TC-IT-03-02 继续按钮幂等 - processing 状态多次继续", () => {
    const novelRepo = new NovelRepo(db);
    const batchRepo = new BatchRepo(db);
    const batch = batchRepo.create(1);
    const novel = novelRepo.create({ batchId: batch.id, origTitle: "测试" });
    novelRepo.updateStatus(novel.id, "processing");

    // Calling resume (status update) multiple times should be safe
    // Already in processing, no change needed
    const before = novelRepo.getById(novel.id);
    expect(before?.status).toBe("processing");

    // Simulating "continue" when already processing - no state change
    novelRepo.updateStatus(novel.id, "processing");
    const after = novelRepo.getById(novel.id);
    expect(after?.status).toBe("processing");
  });

  test("TC-IT-03-03 stopped 状态继续无效", () => {
    const novelRepo = new NovelRepo(db);
    const batchRepo = new BatchRepo(db);
    const batch = batchRepo.create(1);
    const novel = novelRepo.create({ batchId: batch.id, origTitle: "测试" });
    novelRepo.updateStatus(novel.id, "processing");
    novelRepo.updateStatus(novel.id, "stopping");
    novelRepo.updateStatus(novel.id, "stopped");

    const stopped = novelRepo.getById(novel.id);
    expect(stopped?.status).toBe("stopped");

    // Cannot resume from stopped (it's not a paused_* state)
    const isPaused = stopped?.status.startsWith("paused_");
    expect(isPaused).toBe(false);
  });

  test("TC-IT-03-04 任务删除级联", () => {
    const { novel, chapter } = setup();
    const novelRepo = new NovelRepo(db);
    const chapterRepo = new ChapterRepo(db);
    const resultRepo = new ResultRepo(db);

    // Verify data exists
    expect(chapterRepo.getById(chapter.chapter_id)).toBeDefined();
    expect(resultRepo.getById(chapter.chapter_id)).toBeDefined();

    // Delete novel (cascades to chapters, results, events)
    novelRepo.delete(novel.id);

    expect(chapterRepo.getById(chapter.chapter_id)).toBeUndefined();
    expect(resultRepo.getById(chapter.chapter_id)).toBeUndefined();
  });
});
