/**
 * T31 — Integration test: batch with 3 novels, all processed concurrently (default concurrency=5).
 * Verifies: all novels start → all complete → batch complete.
 */
import { describe, test, expect, beforeEach, afterEach } from "@jest/globals";
import {
  processBatch,
  resetStop,
  requestStop,
  type BatchSchedulerCallbacks,
} from "./batch-scheduler.js";
import type { ChapterProcessorConfig } from "./chapter-processor.js";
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
  resetStop();
});

afterEach(() => {
  db.close();
  for (const suffix of ["", "-wal", "-shm"]) {
    const f = dbPath + suffix;
    if (existsSync(f)) unlinkSync(f);
  }
});

describe("T31 - Batch 3-novel concurrent processing", () => {
  test("3 novels all complete and batch completes", async () => {
    const batch = batchRepo.create(3);
    const novel1 = novelRepo.create({ batchId: batch.id, origTitle: "Book 1", sortOrder: 0 });
    const novel2 = novelRepo.create({ batchId: batch.id, origTitle: "Book 2", sortOrder: 1 });
    const novel3 = novelRepo.create({ batchId: batch.id, origTitle: "Book 3", sortOrder: 2 });

    for (const nid of [novel1.id, novel2.id, novel3.id]) {
      chapterRepo.create({ novelId: nid, idx: 0, origTitle: "第一章", origBody: "这是第一章的正文内容用来测试", origWords: 15 });
      chapterRepo.create({ novelId: nid, idx: 1, origTitle: "第二章", origBody: "这是第二章的正文内容用来测试", origWords: 15 });
    }

    const startedNovels = new Set<string>();
    const endedNovels = new Set<string>();
    let batchCompleted = false;

    const callbacks: BatchSchedulerCallbacks = {
      onNovelStart: (id) => startedNovels.add(id),
      onNovelEnd: (id) => endedNovels.add(id),
      onBatchComplete: () => { batchCompleted = true; },
    };

    await processBatch(db, batch.id, makeConfig, callbacks);

    // All 3 novels should have started and ended
    expect(startedNovels.size).toBe(3);
    expect(endedNovels.size).toBe(3);

    // All novels are done
    expect(novelRepo.getById(novel1.id)!.status).toBe("done");
    expect(novelRepo.getById(novel2.id)!.status).toBe("done");
    expect(novelRepo.getById(novel3.id)!.status).toBe("done");

    expect(batchCompleted).toBe(true);
  });

  test("book1 stopped → other books still complete", async () => {
    const batch = batchRepo.create(3);
    const novel1 = novelRepo.create({ batchId: batch.id, origTitle: "Book 1", sortOrder: 0 });
    const novel2 = novelRepo.create({ batchId: batch.id, origTitle: "Book 2", sortOrder: 1 });
    const novel3 = novelRepo.create({ batchId: batch.id, origTitle: "Book 3", sortOrder: 2 });

    // Novel1 has 3 chapters, novels 2 and 3 have 1 each
    chapterRepo.create({ novelId: novel1.id, idx: 0, origTitle: "Ch1", origBody: "book one ch1 content text", origWords: 15 });
    chapterRepo.create({ novelId: novel1.id, idx: 1, origTitle: "Ch2", origBody: "book one ch2 content text", origWords: 15 });
    chapterRepo.create({ novelId: novel1.id, idx: 2, origTitle: "Ch3", origBody: "book one ch3 content text", origWords: 15 });
    chapterRepo.create({ novelId: novel2.id, idx: 0, origTitle: "Ch1", origBody: "book two ch1 content text", origWords: 15 });
    chapterRepo.create({ novelId: novel3.id, idx: 0, origTitle: "Ch1", origBody: "book three ch1 content text", origWords: 15 });

    let book1ChaptersDone = 0;

    const callbacks: BatchSchedulerCallbacks = {
      onChapterDone: (novelId) => {
        if (novelId === novel1.id) {
          book1ChaptersDone++;
          if (book1ChaptersDone === 1) {
            requestStop();
          }
        }
      },
    };

    // Use concurrency=1 so stop only affects book1
    await processBatch(db, batch.id, makeConfig, callbacks, 1);

    // Book 1 should be stopped
    expect(novelRepo.getById(novel1.id)!.status).toBe("stopped");
    // Books 2 and 3 should be done (batch continues)
    expect(novelRepo.getById(novel2.id)!.status).toBe("done");
    expect(novelRepo.getById(novel3.id)!.status).toBe("done");
  });

  test("already-done first novel is skipped", async () => {
    const batch = batchRepo.create(3);
    const novel1 = novelRepo.create({ batchId: batch.id, origTitle: "Book 1", sortOrder: 0 });
    const novel2 = novelRepo.create({ batchId: batch.id, origTitle: "Book 2", sortOrder: 1 });
    const novel3 = novelRepo.create({ batchId: batch.id, origTitle: "Book 3", sortOrder: 2 });

    // Novel1 already done
    novelRepo.updateStatus(novel1.id, "processing");
    novelRepo.updateStatus(novel1.id, "done");

    chapterRepo.create({ novelId: novel2.id, idx: 0, origTitle: "Ch1", origBody: "book two content text here", origWords: 15 });
    chapterRepo.create({ novelId: novel3.id, idx: 0, origTitle: "Ch1", origBody: "book three content text here", origWords: 15 });

    const startedNovels: string[] = [];
    await processBatch(db, batch.id, makeConfig, {
      onNovelStart: (id) => startedNovels.push(id),
    });

    // Novel1 should NOT be started again
    expect(startedNovels).not.toContain(novel1.id);
    expect(startedNovels).toContain(novel2.id);
    expect(startedNovels).toContain(novel3.id);

    expect(novelRepo.getById(novel1.id)!.status).toBe("done");
    expect(novelRepo.getById(novel2.id)!.status).toBe("done");
    expect(novelRepo.getById(novel3.id)!.status).toBe("done");
  });
});
