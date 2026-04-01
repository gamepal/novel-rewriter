import { describe, test, expect, beforeEach, afterEach } from "@jest/globals";
import { createDatabase } from "./index.js";
import { BatchRepo } from "./batch-repo.js";
import { NovelRepo } from "./novel-repo.js";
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
let batchId: string;

beforeEach(() => {
  dbPath = resolve(__dirname2, `../../test-${randomUUID()}.db`);
  db = createDatabase(dbPath);
  batchRepo = new BatchRepo(db);
  novelRepo = new NovelRepo(db);
  batchId = batchRepo.create(1).id;
});

afterEach(() => {
  db.close();
  for (const suffix of ["", "-wal", "-shm"]) {
    const f = dbPath + suffix;
    if (existsSync(f)) unlinkSync(f);
  }
});

describe("NovelRepo", () => {
  test("create and getById", () => {
    const novel = novelRepo.create({
      batchId,
      origTitle: "测试小说",
      newTitle: "新标题",
      tokenBudget: 50000,
    });
    expect(novel.id).toBeDefined();
    expect(novel.orig_title).toBe("测试小说");
    expect(novel.new_title).toBe("新标题");
    expect(novel.status).toBe("queued");
    expect(novel.token_budget).toBe(50000);
    expect(novel.consecutive_error_count).toBe(0);
    expect(JSON.parse(novel.rerun_queue)).toEqual([]);
  });

  test("listByBatch returns novels sorted by sort_order", () => {
    novelRepo.create({ batchId, origTitle: "B", sortOrder: 1 });
    novelRepo.create({ batchId, origTitle: "A", sortOrder: 0 });
    const novels = novelRepo.listByBatch(batchId);
    expect(novels.length).toBe(2);
    expect(novels[0].orig_title).toBe("A");
    expect(novels[1].orig_title).toBe("B");
  });

  test("updateStatus", () => {
    const novel = novelRepo.create({ batchId, origTitle: "test" });
    novelRepo.updateStatus(novel.id, "processing");
    expect(novelRepo.getById(novel.id)!.status).toBe("processing");
  });

  test("updateTotalChapters", () => {
    const novel = novelRepo.create({ batchId, origTitle: "test" });
    novelRepo.updateTotalChapters(novel.id, 42);
    expect(novelRepo.getById(novel.id)!.total_chapters).toBe(42);
  });

  test("updateConfigSnapshot", () => {
    const novel = novelRepo.create({ batchId, origTitle: "test" });
    const snapshot = { rewriteLevel: "medium", origTitle: "test" };
    novelRepo.updateConfigSnapshot(novel.id, snapshot);
    const updated = novelRepo.getById(novel.id)!;
    expect(JSON.parse(updated.config_snapshot)).toEqual(snapshot);
  });

  test("incrementConsecutiveErrorCount and reset", () => {
    const novel = novelRepo.create({ batchId, origTitle: "test" });
    expect(novelRepo.incrementConsecutiveErrorCount(novel.id)).toBe(1);
    expect(novelRepo.incrementConsecutiveErrorCount(novel.id)).toBe(2);
    novelRepo.resetConsecutiveErrorCount(novel.id);
    expect(novelRepo.getById(novel.id)!.consecutive_error_count).toBe(0);
  });

  test("rerunQueue: add, get, remove (idempotent add)", () => {
    const novel = novelRepo.create({ batchId, origTitle: "test" });
    const chId = "ch-001";
    novelRepo.addToRerunQueue(novel.id, chId);
    novelRepo.addToRerunQueue(novel.id, chId); // idempotent
    expect(novelRepo.getRerunQueue(novel.id)).toEqual([chId]);
    novelRepo.addToRerunQueue(novel.id, "ch-002");
    expect(novelRepo.getRerunQueue(novel.id)).toEqual([chId, "ch-002"]);
    novelRepo.removeFromRerunQueue(novel.id, chId);
    expect(novelRepo.getRerunQueue(novel.id)).toEqual(["ch-002"]);
  });

  test("updateTokenBudget", () => {
    const novel = novelRepo.create({ batchId, origTitle: "test" });
    novelRepo.updateTokenBudget(novel.id, 100000);
    expect(novelRepo.getById(novel.id)!.token_budget).toBe(100000);
    novelRepo.updateTokenBudget(novel.id, null);
    expect(novelRepo.getById(novel.id)!.token_budget).toBeNull();
  });

  test("incrementCounts", () => {
    const novel = novelRepo.create({ batchId, origTitle: "test" });
    novelRepo.incrementCounts(novel.id, "done_count");
    novelRepo.incrementCounts(novel.id, "done_count");
    novelRepo.incrementCounts(novel.id, "review_final_count");
    novelRepo.incrementCounts(novel.id, "error_count");
    novelRepo.incrementCounts(novel.id, "skipped_count");
    const updated = novelRepo.getById(novel.id)!;
    expect(updated.done_count).toBe(2);
    expect(updated.review_final_count).toBe(1);
    expect(updated.error_count).toBe(1);
    expect(updated.skipped_count).toBe(1);
  });

  test("addTokens", () => {
    const novel = novelRepo.create({ batchId, origTitle: "test" });
    novelRepo.addTokens(novel.id, 1000, 2000);
    novelRepo.addTokens(novel.id, 500, 1500);
    const updated = novelRepo.getById(novel.id)!;
    expect(updated.total_prompt_tokens).toBe(1500);
    expect(updated.total_completion_tokens).toBe(3500);
  });

  test("delete removes novel", () => {
    const novel = novelRepo.create({ batchId, origTitle: "test" });
    novelRepo.delete(novel.id);
    expect(novelRepo.getById(novel.id)).toBeUndefined();
  });

  test("cascade: deleting batch removes novels", () => {
    const novel = novelRepo.create({ batchId, origTitle: "test" });
    batchRepo.delete(batchId);
    expect(novelRepo.getById(novel.id)).toBeUndefined();
  });
});
