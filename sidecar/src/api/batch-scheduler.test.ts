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
        content: [{ type: "text", text: "　　改写后的内容" + "x".repeat(20) }],
        stop_reason: "end_turn",
        usage: { input_tokens: 100, output_tokens: 200 },
        model: "test",
      }),
      headers: new Headers(),
    } as Response;
  };
}

function makeConfig(novelId: string): ChapterProcessorConfig {
  return {
    providerName: "anthropic",
    apiKey: "test-key",
    model: "test",
    maxTokens: 8192,
    level: "medium",
    keepWordCount: true,
    keepPlot: true,
    keepStyle: true,
    rules: [],
    cacheControl: false,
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

describe("T30 - Batch auto-continue after novel done/stopped", () => {
  test("novel done → next novel auto-starts processing", async () => {
    const batch = batchRepo.create(2);
    const novel1 = novelRepo.create({ batchId: batch.id, origTitle: "Book 1", sortOrder: 0 });
    const novel2 = novelRepo.create({ batchId: batch.id, origTitle: "Book 2", sortOrder: 1 });

    // Add one chapter to each novel
    chapterRepo.create({ novelId: novel1.id, idx: 0, origTitle: "Ch1", origBody: "content for book one chapter", origWords: 20 });
    chapterRepo.create({ novelId: novel2.id, idx: 0, origTitle: "Ch1", origBody: "content for book two chapter", origWords: 20 });

    const novelStartIds: string[] = [];
    const novelEndStatuses: { id: string; status: string }[] = [];

    const callbacks: BatchSchedulerCallbacks = {
      onNovelStart: (id) => novelStartIds.push(id),
      onNovelEnd: (id, status) => novelEndStatuses.push({ id, status }),
    };

    await processBatch(db, batch.id, makeConfig, callbacks);

    // Both novels should have been started
    expect(novelStartIds).toContain(novel1.id);
    expect(novelStartIds).toContain(novel2.id);

    // Both novels should be done
    const n1 = novelRepo.getById(novel1.id)!;
    const n2 = novelRepo.getById(novel2.id)!;
    expect(n1.status).toBe("done");
    expect(n2.status).toBe("done");

    // Both should have end callbacks
    expect(novelEndStatuses).toHaveLength(2);
    expect(novelEndStatuses[0]).toEqual({ id: novel1.id, status: "done" });
    expect(novelEndStatuses[1]).toEqual({ id: novel2.id, status: "done" });
  });

  test("novel stopped → next novel auto-starts (not entire batch exit)", async () => {
    const batch = batchRepo.create(2);
    const novel1 = novelRepo.create({ batchId: batch.id, origTitle: "Book 1", sortOrder: 0 });
    const novel2 = novelRepo.create({ batchId: batch.id, origTitle: "Book 2", sortOrder: 1 });

    // Give novel1 two chapters so we can stop mid-way
    chapterRepo.create({ novelId: novel1.id, idx: 0, origTitle: "Ch1", origBody: "content for book one ch1", origWords: 20 });
    chapterRepo.create({ novelId: novel1.id, idx: 1, origTitle: "Ch2", origBody: "content for book one ch2", origWords: 20 });
    chapterRepo.create({ novelId: novel2.id, idx: 0, origTitle: "Ch1", origBody: "content for book two chapter", origWords: 20 });

    let chapterProcessed = 0;
    const novelEndStatuses: { id: string; status: string }[] = [];

    const callbacks: BatchSchedulerCallbacks = {
      onNovelEnd: (id, status) => novelEndStatuses.push({ id, status }),
      onChapterDone: () => {
        chapterProcessed++;
        // After first chapter of novel1, request stop
        if (chapterProcessed === 1) {
          requestStop();
        }
      },
    };

    await processBatch(db, batch.id, makeConfig, callbacks);

    // Novel1 should be stopped
    const n1 = novelRepo.getById(novel1.id)!;
    expect(n1.status).toBe("stopped");

    // Novel2 should have been processed (not skipped due to batch exit)
    const n2 = novelRepo.getById(novel2.id)!;
    expect(n2.status).toBe("done");

    // Both should have end callbacks
    expect(novelEndStatuses).toHaveLength(2);
    expect(novelEndStatuses[0]).toEqual({ id: novel1.id, status: "stopped" });
    expect(novelEndStatuses[1]).toEqual({ id: novel2.id, status: "done" });
  });

  test("batch currentIndex is updated as novels complete", async () => {
    const batch = batchRepo.create(3);
    const novel1 = novelRepo.create({ batchId: batch.id, origTitle: "Book 1", sortOrder: 0 });
    const novel2 = novelRepo.create({ batchId: batch.id, origTitle: "Book 2", sortOrder: 1 });
    const novel3 = novelRepo.create({ batchId: batch.id, origTitle: "Book 3", sortOrder: 2 });

    chapterRepo.create({ novelId: novel1.id, idx: 0, origTitle: "Ch1", origBody: "content one", origWords: 10 });
    chapterRepo.create({ novelId: novel2.id, idx: 0, origTitle: "Ch1", origBody: "content two", origWords: 10 });
    chapterRepo.create({ novelId: novel3.id, idx: 0, origTitle: "Ch1", origBody: "content three", origWords: 10 });

    await processBatch(db, batch.id, makeConfig);

    // currentIndex should be at last novel (2)
    const updatedBatch = batchRepo.getById(batch.id)!;
    expect(updatedBatch.current_index).toBe(2);

    // All novels done
    expect(novelRepo.getById(novel1.id)!.status).toBe("done");
    expect(novelRepo.getById(novel2.id)!.status).toBe("done");
    expect(novelRepo.getById(novel3.id)!.status).toBe("done");
  });

  test("already done novels are skipped, next queued novel starts", async () => {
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

    // Novel1 should NOT be started again
    expect(novelStartIds).not.toContain(novel1.id);
    // Novel2 and novel3 should be started
    expect(novelStartIds).toContain(novel2.id);
    expect(novelStartIds).toContain(novel3.id);

    expect(novelRepo.getById(novel2.id)!.status).toBe("done");
    expect(novelRepo.getById(novel3.id)!.status).toBe("done");
  });

  test("onBatchComplete fires only after all novels processed", async () => {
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
});
