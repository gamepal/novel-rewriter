/**
 * T31 — Integration test: batch with 3 novels, each auto-continues after the previous one completes.
 * Verifies: novel1 done → novel2 auto-starts → novel2 done → novel3 auto-starts → batch complete.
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
  resetStop();
});

afterEach(() => {
  db.close();
  for (const suffix of ["", "-wal", "-shm"]) {
    const f = dbPath + suffix;
    if (existsSync(f)) unlinkSync(f);
  }
});

describe("T31 - Batch 3-novel auto-continue integration test", () => {
  test("3 novels: book1 done → book2 auto-starts → book2 done → book3 auto-starts → batch complete", async () => {
    const batch = batchRepo.create(3);
    const novel1 = novelRepo.create({ batchId: batch.id, origTitle: "Book 1", sortOrder: 0 });
    const novel2 = novelRepo.create({ batchId: batch.id, origTitle: "Book 2", sortOrder: 1 });
    const novel3 = novelRepo.create({ batchId: batch.id, origTitle: "Book 3", sortOrder: 2 });

    // Each novel has 2 chapters
    for (const nid of [novel1.id, novel2.id, novel3.id]) {
      chapterRepo.create({ novelId: nid, idx: 0, origTitle: "第一章", origBody: "这是第一章的正文内容用来测试", origWords: 15 });
      chapterRepo.create({ novelId: nid, idx: 1, origTitle: "第二章", origBody: "这是第二章的正文内容用来测试", origWords: 15 });
    }

    const events: string[] = [];
    let batchCompleted = false;

    const callbacks: BatchSchedulerCallbacks = {
      onNovelStart: (id) => {
        const n = novelRepo.getById(id)!;
        events.push(`start:${n.orig_title}`);
      },
      onNovelEnd: (id, status) => {
        const n = novelRepo.getById(id)!;
        events.push(`end:${n.orig_title}:${status}`);
      },
      onBatchComplete: () => {
        batchCompleted = true;
        events.push("batch_complete");
      },
    };

    await processBatch(db, batch.id, makeConfig, callbacks);

    // Verify execution order
    expect(events).toEqual([
      "start:Book 1",
      "end:Book 1:done",
      "start:Book 2",
      "end:Book 2:done",
      "start:Book 3",
      "end:Book 3:done",
      "batch_complete",
    ]);

    // Verify all novels are done
    expect(novelRepo.getById(novel1.id)!.status).toBe("done");
    expect(novelRepo.getById(novel2.id)!.status).toBe("done");
    expect(novelRepo.getById(novel3.id)!.status).toBe("done");

    // Batch complete callback fired
    expect(batchCompleted).toBe(true);

    // Final currentIndex is last novel
    expect(batchRepo.getById(batch.id)!.current_index).toBe(2);
  });

  test("3 novels: book1 stopped mid-way → book2 auto-starts → book2 done → book3 done", async () => {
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
          // Stop after first chapter of book 1
          if (book1ChaptersDone === 1) {
            requestStop();
          }
        }
      },
    };

    await processBatch(db, batch.id, makeConfig, callbacks);

    // Book 1 should be stopped
    expect(novelRepo.getById(novel1.id)!.status).toBe("stopped");
    // Books 2 and 3 should be done
    expect(novelRepo.getById(novel2.id)!.status).toBe("done");
    expect(novelRepo.getById(novel3.id)!.status).toBe("done");
  });

  test("batch with already-done first novel skips it and processes remaining", async () => {
    const batch = batchRepo.create(3);
    const novel1 = novelRepo.create({ batchId: batch.id, origTitle: "Book 1", sortOrder: 0 });
    const novel2 = novelRepo.create({ batchId: batch.id, origTitle: "Book 2", sortOrder: 1 });
    const novel3 = novelRepo.create({ batchId: batch.id, origTitle: "Book 3", sortOrder: 2 });

    // Novel1 already done (simulates resume after restart)
    novelRepo.updateStatus(novel1.id, "processing");
    novelRepo.updateStatus(novel1.id, "done");

    chapterRepo.create({ novelId: novel2.id, idx: 0, origTitle: "Ch1", origBody: "book two content text here", origWords: 15 });
    chapterRepo.create({ novelId: novel3.id, idx: 0, origTitle: "Ch1", origBody: "book three content text here", origWords: 15 });

    const startedNovels: string[] = [];
    await processBatch(db, batch.id, makeConfig, {
      onNovelStart: (id) => startedNovels.push(id),
    });

    // Novel1 should NOT have been started again
    expect(startedNovels).not.toContain(novel1.id);
    expect(startedNovels).toEqual([novel2.id, novel3.id]);

    // All should be done
    expect(novelRepo.getById(novel1.id)!.status).toBe("done");
    expect(novelRepo.getById(novel2.id)!.status).toBe("done");
    expect(novelRepo.getById(novel3.id)!.status).toBe("done");
  });
});
