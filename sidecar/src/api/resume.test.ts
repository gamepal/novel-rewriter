import { describe, test, expect, beforeEach, afterEach } from "@jest/globals";
import { processChapter } from "./chapter-processor.js";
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
let novelId: string;
let chapterRepo: ChapterRepo;
let resultRepo: ResultRepo;

let apiCallCount = 0;

function mockFetch() {
  return async (): Promise<Response> => {
    apiCallCount++;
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

const config: ChapterProcessorConfig = {
  providerName: "deepseek",
  apiKey: "test-key",
  model: "test",
  maxTokens: 8192,
  level: "medium",
  keepWordCount: true,
  keepPlot: true,
  keepStyle: true,
  rules: [],
};

beforeEach(() => {
  dbPath = resolve(__dirname2, `../../test-${randomUUID()}.db`);
  db = createDatabase(dbPath);
  const batchRepo = new BatchRepo(db);
  const novelRepo = new NovelRepo(db);
  chapterRepo = new ChapterRepo(db);
  resultRepo = new ResultRepo(db);

  const batch = batchRepo.create(1);
  const novel = novelRepo.create({ batchId: batch.id, origTitle: "test" });
  novelId = novel.id;
  apiCallCount = 0;
});

afterEach(() => {
  db.close();
  for (const suffix of ["", "-wal", "-shm"]) {
    const f = dbPath + suffix;
    if (existsSync(f)) unlinkSync(f);
  }
});

describe("Resume/continue processing", () => {
  test("already-done chapters are not reprocessed (no API call)", async () => {
    const ch = chapterRepo.create({
      novelId,
      idx: 0,
      origTitle: "Ch1",
      origBody: "some content here",
      origWords: 15,
    });

    // First: mark as done
    resultRepo.create({ chapterId: ch.chapter_id, novelId });
    resultRepo.updateStatus(ch.chapter_id, "done");
    resultRepo.updateBody(ch.chapter_id, "already rewritten", 15, 0);

    // Process: should skip without calling API
    const result = await processChapter(db, novelId, ch.chapter_id, {
      ...config,
      customFetch: mockFetch() as any,
    });

    expect(result.outcome).toBe("skipped");
    expect(apiCallCount).toBe(0);
  });

  test("error chapters are not reprocessed until reset", async () => {
    const ch = chapterRepo.create({
      novelId,
      idx: 0,
      origTitle: "Ch1",
      origBody: "some content",
      origWords: 10,
    });

    // Mark as error
    resultRepo.create({ chapterId: ch.chapter_id, novelId });
    resultRepo.updateStatus(ch.chapter_id, "error");

    // Should skip
    const result = await processChapter(db, novelId, ch.chapter_id, {
      ...config,
      customFetch: mockFetch() as any,
    });

    expect(result.outcome).toBe("skipped");
    expect(apiCallCount).toBe(0);
  });

  test("pending chapter after resume gets processed", async () => {
    const ch1 = chapterRepo.create({
      novelId,
      idx: 0,
      origTitle: "Ch1",
      origBody: "done chapter content",
      origWords: 15,
    });
    const ch2 = chapterRepo.create({
      novelId,
      idx: 1,
      origTitle: "Ch2",
      origBody: "pending chapter content here",
      origWords: 20,
    });

    // Ch1 is done
    resultRepo.create({ chapterId: ch1.chapter_id, novelId });
    resultRepo.updateStatus(ch1.chapter_id, "done");
    resultRepo.updateBody(ch1.chapter_id, "rewritten ch1", 10, 0);

    // Ch2 has no result (pending)
    // Process ch1 → should skip
    const r1 = await processChapter(db, novelId, ch1.chapter_id, {
      ...config,
      customFetch: mockFetch() as any,
    });
    expect(r1.outcome).toBe("skipped");
    expect(apiCallCount).toBe(0);

    // Process ch2 → should make API call
    const r2 = await processChapter(db, novelId, ch2.chapter_id, {
      ...config,
      customFetch: mockFetch() as any,
    });
    expect(r2.outcome).toBe("done");
    // 1 API call for rewrite + 1 for rolling context extraction
    expect(apiCallCount).toBeGreaterThanOrEqual(1);

    // Verify ch2 has result now
    const ch2Result = resultRepo.getById(ch2.chapter_id)!;
    expect(ch2Result.status).toBe("done");
    expect(ch2Result.new_body).toBeTruthy();
  });
});
