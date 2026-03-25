import { describe, test, expect, beforeEach, afterEach } from "@jest/globals";
import { healGhostStates } from "./ghost-healer.js";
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

beforeEach(() => {
  dbPath = resolve(__dirname2, `../../test-${randomUUID()}.db`);
  db = createDatabase(dbPath);
});

afterEach(() => {
  db.close();
  for (const suffix of ["", "-wal", "-shm"]) {
    const f = dbPath + suffix;
    if (existsSync(f)) unlinkSync(f);
  }
});

describe("healGhostStates", () => {
  test("resets processing novels to queued", () => {
    const batchRepo = new BatchRepo(db);
    const novelRepo = new NovelRepo(db);
    const batch = batchRepo.create(1);
    const novel = novelRepo.create({ batchId: batch.id, origTitle: "test" });
    novelRepo.updateStatus(novel.id, "processing");

    const result = healGhostStates(db);
    expect(result.novelsReset).toBe(1);
    expect(novelRepo.getById(novel.id)!.status).toBe("queued");
  });

  test("resets stopping novels to stopped", () => {
    const batchRepo = new BatchRepo(db);
    const novelRepo = new NovelRepo(db);
    const batch = batchRepo.create(1);
    const novel = novelRepo.create({ batchId: batch.id, origTitle: "test" });
    // Force status to stopping (bypass state machine for test)
    db.prepare("UPDATE novels SET status = 'stopping' WHERE id = ?").run(novel.id);

    const result = healGhostStates(db);
    expect(result.novelsReset).toBe(1);
    expect(novelRepo.getById(novel.id)!.status).toBe("stopped");
  });

  test("resets processing results to pending", () => {
    const batchRepo = new BatchRepo(db);
    const novelRepo = new NovelRepo(db);
    const chapterRepo = new ChapterRepo(db);
    const resultRepo = new ResultRepo(db);

    const batch = batchRepo.create(1);
    const novel = novelRepo.create({ batchId: batch.id, origTitle: "test" });
    const ch = chapterRepo.create({
      novelId: novel.id,
      idx: 0,
      origTitle: "t",
      origBody: "b",
      origWords: 1,
    });
    resultRepo.create({ chapterId: ch.chapter_id, novelId: novel.id });
    resultRepo.updateStatus(ch.chapter_id, "processing");

    const result = healGhostStates(db);
    expect(result.resultsReset).toBe(1);
    expect(resultRepo.getById(ch.chapter_id)!.status).toBe("pending");
  });

  test("does not affect done/error/review states", () => {
    const batchRepo = new BatchRepo(db);
    const novelRepo = new NovelRepo(db);
    const chapterRepo = new ChapterRepo(db);
    const resultRepo = new ResultRepo(db);

    const batch = batchRepo.create(1);
    const novel = novelRepo.create({ batchId: batch.id, origTitle: "test" });
    novelRepo.updateStatus(novel.id, "processing");
    novelRepo.updateStatus(novel.id, "done");

    const ch = chapterRepo.create({
      novelId: novel.id,
      idx: 0,
      origTitle: "t",
      origBody: "b",
      origWords: 1,
    });
    resultRepo.create({ chapterId: ch.chapter_id, novelId: novel.id });
    resultRepo.updateStatus(ch.chapter_id, "done");

    const result = healGhostStates(db);
    expect(result.novelsReset).toBe(0);
    expect(result.resultsReset).toBe(0);
    expect(novelRepo.getById(novel.id)!.status).toBe("done");
    expect(resultRepo.getById(ch.chapter_id)!.status).toBe("done");
  });

  test("no ghost states → zero changes", () => {
    const result = healGhostStates(db);
    expect(result.novelsReset).toBe(0);
    expect(result.resultsReset).toBe(0);
  });
});
