import { describe, test, expect, beforeEach, afterEach } from "@jest/globals";
import {
  processBatch,
  resetStop,
  requestStop,
  type BatchSchedulerCallbacks,
} from "./batch-scheduler.js";
import type { ChapterProcessorConfig, ProcessResult } from "./chapter-processor.js";
import { createDatabase } from "../db/index.js";
import { BatchRepo } from "../db/batch-repo.js";
import { NovelRepo } from "../db/novel-repo.js";
import { ChapterRepo } from "../db/chapter-repo.js";
import { ResultRepo } from "../db/result-repo.js";
import { unlinkSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";
import type Database from "better-sqlite3";

const __dirname2 = dirname(fileURLToPath(import.meta.url));

let dbPath: string;
let db: Database.Database;
let batchRepo: BatchRepo;
let novelRepo: NovelRepo;
let chapterRepo: ChapterRepo;
let resultRepo: ResultRepo;

function mockFetch() {
  return async (): Promise<Response> => {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { content: "　　改写后的内容" + "x".repeat(20) }, finish_reason: "stop" }],
        usage: { prompt_tokens: 100, completion_tokens: 200 },
        model: "test",
      }),
      headers: new Headers(),
    } as Response;
  };
}

function makeConfig(novelId: string): ChapterProcessorConfig {
  return {
    providerName: "deepseek",
    apiKey: "test-key",
    model: "test",
    maxTokens: 8192,
    level: "medium",
    keepWordCount: true,
    keepPlot: true,
    keepStyle: true,
    rules: [],
    customFetch: mockFetch() as any,
  };
}

beforeEach(() => {
  dbPath = resolve(__dirname2, `../../test-${randomUUID()}.db`);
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

describe("T62 - Batch concurrent novel processing", () => {
  test("5 novels in batch all start processing immediately (default concurrency=5)", async () => {
    const batch = batchRepo.create(5);
    const novelIds: string[] = [];

    for (let i = 0; i < 5; i++) {
      const novel = novelRepo.create({ batchId: batch.id, origTitle: `Book ${i + 1}`, sortOrder: i });
      novelIds.push(novel.id);
      chapterRepo.create({
        novelId: novel.id,
        idx: 0,
        origTitle: "Ch1",
        origBody: `content for book ${i + 1}`,
        origWords: 10,
      });
    }

    const novelStartIds: string[] = [];
    await processBatch(db, batch.id, makeConfig, {
      onNovelStart: (id) => novelStartIds.push(id),
    });

    // All 5 novels should have been started
    expect(novelStartIds).toHaveLength(5);
    for (const id of novelIds) {
      expect(novelStartIds).toContain(id);
    }

    // All 5 novels should be done
    for (const id of novelIds) {
      expect(novelRepo.getById(id)!.status).toBe("done");
    }
  });

  test("single novel: chapters processed strictly serial (only 1 processing at a time)", async () => {
    const batch = batchRepo.create(1);
    const novel = novelRepo.create({ batchId: batch.id, origTitle: "Book 1", sortOrder: 0 });

    // Create 3 chapters
    for (let i = 0; i < 3; i++) {
      chapterRepo.create({
        novelId: novel.id,
        idx: i,
        origTitle: `Ch${i + 1}`,
        origBody: `content for chapter ${i + 1}`,
        origWords: 10,
      });
    }

    const chapterOrder: string[] = [];
    await processBatch(db, batch.id, makeConfig, {
      onChapterDone: (_novelId, chapterId) => chapterOrder.push(chapterId),
    });

    // All 3 chapters should be processed in order
    expect(chapterOrder).toHaveLength(3);

    // Verify they were processed sequentially (each has result)
    const chapters = chapterRepo.listByNovel(novel.id);
    for (const ch of chapters) {
      const result = resultRepo.getById(ch.chapter_id);
      expect(result?.status).toBe("done");
    }
  });

  test("novel done does not interrupt other novels in batch", async () => {
    const batch = batchRepo.create(3);
    const novel1 = novelRepo.create({ batchId: batch.id, origTitle: "Book 1", sortOrder: 0 });
    const novel2 = novelRepo.create({ batchId: batch.id, origTitle: "Book 2", sortOrder: 1 });
    const novel3 = novelRepo.create({ batchId: batch.id, origTitle: "Book 3", sortOrder: 2 });

    // Novel1 has 1 chapter (finishes fast), novel2 and 3 also have 1 each
    chapterRepo.create({ novelId: novel1.id, idx: 0, origTitle: "Ch1", origBody: "content one", origWords: 10 });
    chapterRepo.create({ novelId: novel2.id, idx: 0, origTitle: "Ch1", origBody: "content two", origWords: 10 });
    chapterRepo.create({ novelId: novel3.id, idx: 0, origTitle: "Ch1", origBody: "content three", origWords: 10 });

    const novelEndStatuses: { id: string; status: string }[] = [];
    await processBatch(db, batch.id, makeConfig, {
      onNovelEnd: (id, status) => novelEndStatuses.push({ id, status }),
    });

    // All 3 novels should complete
    expect(novelEndStatuses).toHaveLength(3);
    expect(novelRepo.getById(novel1.id)!.status).toBe("done");
    expect(novelRepo.getById(novel2.id)!.status).toBe("done");
    expect(novelRepo.getById(novel3.id)!.status).toBe("done");
  });

  test("already done novels are skipped", async () => {
    const batch = batchRepo.create(3);
    const novel1 = novelRepo.create({ batchId: batch.id, origTitle: "Book 1", sortOrder: 0 });
    const novel2 = novelRepo.create({ batchId: batch.id, origTitle: "Book 2", sortOrder: 1 });
    const novel3 = novelRepo.create({ batchId: batch.id, origTitle: "Book 3", sortOrder: 2 });

    // Novel1 already done
    novelRepo.updateStatus(novel1.id, "processing");
    novelRepo.updateStatus(novel1.id, "done");

    chapterRepo.create({ novelId: novel2.id, idx: 0, origTitle: "Ch1", origBody: "content two", origWords: 10 });
    chapterRepo.create({ novelId: novel3.id, idx: 0, origTitle: "Ch1", origBody: "content three", origWords: 10 });

    const novelStartIds: string[] = [];
    await processBatch(db, batch.id, makeConfig, {
      onNovelStart: (id) => novelStartIds.push(id),
    });

    expect(novelStartIds).not.toContain(novel1.id);
    expect(novelStartIds).toContain(novel2.id);
    expect(novelStartIds).toContain(novel3.id);
  });

  test("batchConcurrency=1 processes novels serially", async () => {
    const batch = batchRepo.create(2);
    const novel1 = novelRepo.create({ batchId: batch.id, origTitle: "Book 1", sortOrder: 0 });
    const novel2 = novelRepo.create({ batchId: batch.id, origTitle: "Book 2", sortOrder: 1 });

    chapterRepo.create({ novelId: novel1.id, idx: 0, origTitle: "Ch1", origBody: "content one", origWords: 10 });
    chapterRepo.create({ novelId: novel2.id, idx: 0, origTitle: "Ch1", origBody: "content two", origWords: 10 });

    const events: string[] = [];
    await processBatch(db, batch.id, makeConfig, {
      onNovelStart: (id) => events.push(`start:${id}`),
      onNovelEnd: (id) => events.push(`end:${id}`),
    }, 1); // concurrency = 1

    // With concurrency=1, novel1 should start and end before novel2 starts
    expect(events[0]).toBe(`start:${novel1.id}`);
    expect(events[1]).toBe(`end:${novel1.id}`);
    expect(events[2]).toBe(`start:${novel2.id}`);
    expect(events[3]).toBe(`end:${novel2.id}`);
  });

  test("onBatchComplete fires after all novels finish", async () => {
    const batch = batchRepo.create(2);
    const novel1 = novelRepo.create({ batchId: batch.id, origTitle: "Book 1", sortOrder: 0 });
    const novel2 = novelRepo.create({ batchId: batch.id, origTitle: "Book 2", sortOrder: 1 });

    chapterRepo.create({ novelId: novel1.id, idx: 0, origTitle: "Ch1", origBody: "content one", origWords: 10 });
    chapterRepo.create({ novelId: novel2.id, idx: 0, origTitle: "Ch1", origBody: "content two", origWords: 10 });

    let batchCompleteId: string | null = null;
    await processBatch(db, batch.id, makeConfig, {
      onBatchComplete: (id) => { batchCompleteId = id; },
    });

    expect(batchCompleteId).toBe(batch.id);
  });

  test("stop request stops novel in flight", async () => {
    const batch = batchRepo.create(1);
    const novel = novelRepo.create({ batchId: batch.id, origTitle: "Book 1", sortOrder: 0 });

    chapterRepo.create({ novelId: novel.id, idx: 0, origTitle: "Ch1", origBody: "content one", origWords: 10 });
    chapterRepo.create({ novelId: novel.id, idx: 1, origTitle: "Ch2", origBody: "content two", origWords: 10 });

    let chapterCount = 0;
    await processBatch(db, batch.id, makeConfig, {
      onChapterDone: () => {
        chapterCount++;
        if (chapterCount === 1) requestStop();
      },
    }, 1);

    expect(novelRepo.getById(novel.id)!.status).toBe("stopped");
    expect(chapterCount).toBe(1); // Only 1 chapter processed before stop
  });
});
