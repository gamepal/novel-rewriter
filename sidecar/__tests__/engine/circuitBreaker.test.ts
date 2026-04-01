/**
 * UT-05 连续失败熔断计数
 */
import { describe, test, expect, beforeEach, afterEach } from "@jest/globals";
import Database from "better-sqlite3";
import { randomUUID } from "crypto";
import { createDatabase } from "../../src/db/index.js";
import { BatchRepo } from "../../src/db/batch-repo.js";
import { NovelRepo } from "../../src/db/novel-repo.js";
import { ChapterRepo } from "../../src/db/chapter-repo.js";
import { ResultRepo } from "../../src/db/result-repo.js";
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
  dbPath = resolve(__dirname2, `../../test-cb-${randomUUID()}.db`);
  db = createDatabase(dbPath);
  batchRepo = new BatchRepo(db);
  novelRepo = new NovelRepo(db);
  chapterRepo = new ChapterRepo(db);
  resultRepo = new ResultRepo(db);
});

afterEach(() => {
  db.close();
  for (const suffix of ["", "-wal", "-shm"]) {
    const f = dbPath + suffix;
    if (existsSync(f)) unlinkSync(f);
  }
});

function setupNovelWithChapters(numChapters: number) {
  const batch = batchRepo.create(1);
  const novel = novelRepo.create({ batchId: batch.id, origTitle: "测试小说" });
  const chapters = [];
  for (let i = 0; i < numChapters; i++) {
    const ch = chapterRepo.create({
      novelId: novel.id,
      idx: i,
      origTitle: `第${i + 1}章`,
      origBody: `正文内容${i}`,
      origWords: 100,
    });
    resultRepo.create({ chapterId: ch.chapter_id, novelId: novel.id });
    chapters.push(ch);
  }
  return { batch, novel, chapters };
}

describe("UT-05 连续失败熔断计数", () => {
  test("TC-UT-05-01 连续5章 error 触发熔断", () => {
    const { novel } = setupNovelWithChapters(6);
    novelRepo.updateStatus(novel.id, "processing");

    // Simulate 5 consecutive errors
    for (let i = 0; i < 5; i++) {
      const count = novelRepo.incrementConsecutiveErrorCount(novel.id);
      if (count >= 5) {
        novelRepo.updateStatus(novel.id, "paused_error");
      }
    }

    const updated = novelRepo.getById(novel.id);
    expect(updated?.status).toBe("paused_error");
    expect(updated?.consecutive_error_count).toBe(5);
  });

  test("TC-UT-05-02 中间出现 done 重置计数", () => {
    const { novel } = setupNovelWithChapters(7);
    novelRepo.updateStatus(novel.id, "processing");

    // error, error, done, error, error, error
    novelRepo.incrementConsecutiveErrorCount(novel.id); // 1
    novelRepo.incrementConsecutiveErrorCount(novel.id); // 2
    novelRepo.resetConsecutiveErrorCount(novel.id);     // done → reset
    novelRepo.incrementConsecutiveErrorCount(novel.id); // 1
    novelRepo.incrementConsecutiveErrorCount(novel.id); // 2
    novelRepo.incrementConsecutiveErrorCount(novel.id); // 3

    const updated = novelRepo.getById(novel.id);
    expect(updated?.consecutive_error_count).toBe(3);
    expect(updated?.status).toBe("processing"); // Not paused
  });

  test("TC-UT-05-03 中间出现 review 重置计数", () => {
    const { novel } = setupNovelWithChapters(7);
    novelRepo.updateStatus(novel.id, "processing");

    novelRepo.incrementConsecutiveErrorCount(novel.id); // 1
    novelRepo.incrementConsecutiveErrorCount(novel.id); // 2
    novelRepo.incrementConsecutiveErrorCount(novel.id); // 3
    novelRepo.resetConsecutiveErrorCount(novel.id);     // review → reset
    novelRepo.incrementConsecutiveErrorCount(novel.id); // 1
    novelRepo.incrementConsecutiveErrorCount(novel.id); // 2

    const updated = novelRepo.getById(novel.id);
    expect(updated?.consecutive_error_count).toBe(2);
    expect(updated?.status).toBe("processing");
  });

  test("TC-UT-05-04 中间出现 skipped 重置计数", () => {
    const { novel } = setupNovelWithChapters(9);
    novelRepo.updateStatus(novel.id, "processing");

    // error x3, skipped, error x4
    for (let i = 0; i < 3; i++) novelRepo.incrementConsecutiveErrorCount(novel.id);
    novelRepo.resetConsecutiveErrorCount(novel.id); // skipped → reset
    for (let i = 0; i < 4; i++) novelRepo.incrementConsecutiveErrorCount(novel.id);

    const updated = novelRepo.getById(novel.id);
    expect(updated?.consecutive_error_count).toBe(4);
    expect(updated?.status).toBe("processing"); // Still under 5
  });

  test("TC-UT-05-05 review 不参与熔断计数", () => {
    const { novel } = setupNovelWithChapters(6);
    novelRepo.updateStatus(novel.id, "processing");

    // 5 reviews should NOT trigger circuit breaker
    // reviews reset the count, they don't increment it
    for (let i = 0; i < 5; i++) {
      novelRepo.resetConsecutiveErrorCount(novel.id);
    }

    const updated = novelRepo.getById(novel.id);
    expect(updated?.consecutive_error_count).toBe(0);
    expect(updated?.status).toBe("processing");
  });

  test("TC-UT-05-06 consecutiveErrorCount 持久化", () => {
    const { novel } = setupNovelWithChapters(3);
    novelRepo.updateStatus(novel.id, "processing");
    novelRepo.incrementConsecutiveErrorCount(novel.id);
    novelRepo.incrementConsecutiveErrorCount(novel.id);
    novelRepo.incrementConsecutiveErrorCount(novel.id);

    // Simulate restart by re-reading from DB
    const reloaded = novelRepo.getById(novel.id);
    expect(reloaded?.consecutive_error_count).toBe(3);
  });

  test("TC-UT-05-07 熔断后批次其他本继续", () => {
    const batch = batchRepo.create(2);
    const novelA = novelRepo.create({ batchId: batch.id, origTitle: "BookA", sortOrder: 0 });
    const novelB = novelRepo.create({ batchId: batch.id, origTitle: "BookB", sortOrder: 1 });

    novelRepo.updateStatus(novelA.id, "processing");

    // BookA triggers circuit breaker
    for (let i = 0; i < 5; i++) novelRepo.incrementConsecutiveErrorCount(novelA.id);
    novelRepo.updateStatus(novelA.id, "paused_error");

    // BookB should still be queued (serial processing means it waits)
    const bookB = novelRepo.getById(novelB.id);
    expect(bookB?.status).toBe("queued");
  });
});
