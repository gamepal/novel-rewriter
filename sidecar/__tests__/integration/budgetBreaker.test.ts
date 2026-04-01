/**
 * IT-07 Token 预算熔断
 */
import { describe, test, expect, beforeEach, afterEach } from "@jest/globals";
import Database from "better-sqlite3";
import { randomUUID } from "crypto";
import { createDatabase } from "../../src/db/index.js";
import { BatchRepo } from "../../src/db/batch-repo.js";
import { NovelRepo } from "../../src/db/novel-repo.js";
import { ChapterRepo } from "../../src/db/chapter-repo.js";
import { ResultRepo } from "../../src/db/result-repo.js";
import { processBatch, resetStop } from "../../src/api/batch-scheduler.js";
import type { ChapterProcessorConfig } from "../../src/api/chapter-processor.js";
import { unlinkSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname2 = dirname(fileURLToPath(import.meta.url));

let db: Database.Database;
let dbPath: string;

beforeEach(() => {
  dbPath = resolve(__dirname2, `../../test-budget-${randomUUID()}.db`);
  db = createDatabase(dbPath);
  resetStop();
});

afterEach(() => {
  db.close();
  for (const suffix of ["", "-wal", "-shm"]) {
    const f = dbPath + suffix;
    if (existsSync(f)) unlinkSync(f);
  }
});

function mockConfig(tokenPerCall: number = 200): (_id: string) => ChapterProcessorConfig {
  return (_id: string) => ({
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
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "改写后的文本" }, finish_reason: "stop" }],
          usage: { prompt_tokens: tokenPerCall / 2, completion_tokens: tokenPerCall / 2 },
          model: "deepseek-chat",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    },
  });
}

describe("IT-07 Token 预算熔断", () => {
  test("TC-IT-07-01 累计 Token 超预算 → paused_budget", async () => {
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
    novelRepo.updateTokenBudget(novel.id, 10000);
    // Pre-fill near budget
    novelRepo.addTokens(novel.id, 4950, 4950); // 9900 total

    for (let i = 0; i < 3; i++) {
      const ch = chapterRepo.create({
        novelId: novel.id, idx: i, origTitle: `第${i + 1}章`,
        origBody: "正文内容测试", origWords: 6,
      });
      resultRepo.create({ chapterId: ch.chapter_id, novelId: novel.id });
    }
    novelRepo.updateTotalChapters(novel.id, 3);

    // Each call adds 200 tokens, 9900 + 200 = 10100 > 10000
    await processBatch(db, batch.id, mockConfig(200));

    const updated = novelRepo.getById(novel.id);
    expect(updated?.status).toBe("paused_budget");
  }, 30000);

  test("TC-IT-07-02 paused_budget 暂停当前本，其他本继续处理", async () => {
    const batchRepo = new BatchRepo(db);
    const novelRepo = new NovelRepo(db);
    const chapterRepo = new ChapterRepo(db);
    const resultRepo = new ResultRepo(db);

    const batch = batchRepo.create(2);
    const novelA = novelRepo.create({ batchId: batch.id, origTitle: "BookA", sortOrder: 0 });
    const novelB = novelRepo.create({ batchId: batch.id, origTitle: "BookB", sortOrder: 1 });

    novelRepo.updateTokenBudget(novelA.id, 50); // Very low budget
    novelRepo.addTokens(novelA.id, 26, 26); // Already over limit (52 > 50), pre-check triggers

    for (const nid of [novelA.id, novelB.id]) {
      const ch = chapterRepo.create({
        novelId: nid, idx: 0, origTitle: "第一章",
        origBody: "正文", origWords: 2,
      });
      resultRepo.create({ chapterId: ch.chapter_id, novelId: nid });
      novelRepo.updateTotalChapters(nid, 1);
    }

    await processBatch(db, batch.id, mockConfig(200));

    expect(novelRepo.getById(novelA.id)?.status).toBe("paused_budget");
    // BookB is processed (batch continues past paused books in serial mode)
    expect(novelRepo.getById(novelB.id)?.status).toBe("done");
  }, 30000);

  test("TC-IT-07-03 无预算上限时不熔断", async () => {
    const batchRepo = new BatchRepo(db);
    const novelRepo = new NovelRepo(db);
    const chapterRepo = new ChapterRepo(db);
    const resultRepo = new ResultRepo(db);

    const batch = batchRepo.create(1);
    const novel = novelRepo.create({
      batchId: batch.id, origTitle: "测试",
      configSnapshot: { provider: "deepseek", model: "deepseek-chat", level: "medium" },
    });
    // No token budget set (null)
    novelRepo.addTokens(novel.id, 50000, 50000); // 100k tokens, no budget

    const ch = chapterRepo.create({
      novelId: novel.id, idx: 0, origTitle: "第一章",
      origBody: "正文内容", origWords: 4,
    });
    resultRepo.create({ chapterId: ch.chapter_id, novelId: novel.id });
    novelRepo.updateTotalChapters(novel.id, 1);

    await processBatch(db, batch.id, mockConfig(200));

    const updated = novelRepo.getById(novel.id);
    expect(updated?.status).toBe("done"); // Not paused
  }, 30000);
});
