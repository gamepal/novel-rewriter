import { describe, test, expect, beforeEach, afterEach } from "@jest/globals";
import { createDatabase } from "./index.js";
import { BatchRepo } from "./batch-repo.js";
import { NovelRepo } from "./novel-repo.js";
import { ChapterRepo } from "./chapter-repo.js";
import { ResultRepo } from "./result-repo.js";
import { unlinkSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";
import type Database from "better-sqlite3";

const __dirname2 = dirname(fileURLToPath(import.meta.url));

let dbPath: string;
let db: Database.Database;
let resultRepo: ResultRepo;
let chapterRepo: ChapterRepo;
let novelId: string;
let chapterId: string;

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
  const ch = chapterRepo.create({
    novelId,
    idx: 0,
    origTitle: "Ch1",
    origBody: "body",
    origWords: 4,
  });
  chapterId = ch.chapter_id;
});

afterEach(() => {
  db.close();
  for (const suffix of ["", "-wal", "-shm"]) {
    const f = dbPath + suffix;
    if (existsSync(f)) unlinkSync(f);
  }
});

describe("ResultRepo", () => {
  test("create and getById", () => {
    const result = resultRepo.create({ chapterId, novelId });
    expect(result.chapter_id).toBe(chapterId);
    expect(result.novel_id).toBe(novelId);
    expect(result.status).toBe("pending");
    expect(result.request_retry_count).toBe(0);
    expect(result.regen_retry_count).toBe(0);
    expect(JSON.parse(result.quality_flags)).toEqual([]);
  });

  test("listByNovel returns results ordered by chapter idx", () => {
    const ch2 = chapterRepo.create({
      novelId,
      idx: 1,
      origTitle: "Ch2",
      origBody: "body2",
      origWords: 5,
    });
    resultRepo.create({ chapterId, novelId });
    resultRepo.create({ chapterId: ch2.chapter_id, novelId });
    const list = resultRepo.listByNovel(novelId);
    expect(list.length).toBe(2);
    expect(list[0].chapter_id).toBe(chapterId);
    expect(list[1].chapter_id).toBe(ch2.chapter_id);
  });

  test("updateBody", () => {
    resultRepo.create({ chapterId, novelId });
    resultRepo.updateBody(chapterId, "改写后的正文", 6, 50.0);
    const updated = resultRepo.getById(chapterId)!;
    expect(updated.new_body).toBe("改写后的正文");
    expect(updated.new_words).toBe(6);
    expect(updated.word_diff_pct).toBe(50.0);
  });

  test("updateStatus", () => {
    resultRepo.create({ chapterId, novelId });
    resultRepo.updateStatus(chapterId, "done");
    expect(resultRepo.getById(chapterId)!.status).toBe("done");
  });

  test("updateStopReason", () => {
    resultRepo.create({ chapterId, novelId });
    resultRepo.updateStopReason(chapterId, "end_turn");
    expect(resultRepo.getById(chapterId)!.stop_reason).toBe("end_turn");
  });

  test("updateTokens", () => {
    resultRepo.create({ chapterId, novelId });
    resultRepo.updateTokens(chapterId, 1000, 2000);
    const updated = resultRepo.getById(chapterId)!;
    expect(updated.prompt_tokens).toBe(1000);
    expect(updated.completion_tokens).toBe(2000);
  });

  test("incrementRequestRetryCount", () => {
    resultRepo.create({ chapterId, novelId });
    expect(resultRepo.incrementRequestRetryCount(chapterId)).toBe(1);
    expect(resultRepo.incrementRequestRetryCount(chapterId)).toBe(2);
  });

  test("incrementRegenRetryCount", () => {
    resultRepo.create({ chapterId, novelId });
    expect(resultRepo.incrementRegenRetryCount(chapterId)).toBe(1);
    expect(resultRepo.incrementRegenRetryCount(chapterId)).toBe(2);
    expect(resultRepo.incrementRegenRetryCount(chapterId)).toBe(3);
  });

  test("setError", () => {
    resultRepo.create({ chapterId, novelId });
    resultRepo.setError(chapterId, "API timeout", "api_error");
    const updated = resultRepo.getById(chapterId)!;
    expect(updated.error).toBe("API timeout");
    expect(updated.failure_type).toBe("api_error");
  });

  test("setQualityFlags and getQualityFlags", () => {
    resultRepo.create({ chapterId, novelId });
    resultRepo.setQualityFlags(chapterId, [
      "original_name_leaked",
      "content_duplicated",
    ]);
    const flags = resultRepo.getQualityFlags(chapterId);
    expect(flags).toEqual(["original_name_leaked", "content_duplicated"]);
  });

  test("setPossiblyAffected", () => {
    resultRepo.create({ chapterId, novelId });
    resultRepo.setPossiblyAffected(chapterId, true);
    expect(resultRepo.getById(chapterId)!.possibly_affected).toBe(1);
    resultRepo.setPossiblyAffected(chapterId, false);
    expect(resultRepo.getById(chapterId)!.possibly_affected).toBe(0);
  });

  test("resetForRerun", () => {
    resultRepo.create({ chapterId, novelId });
    resultRepo.updateBody(chapterId, "old rewrite", 10, 20);
    resultRepo.updateStatus(chapterId, "done");
    resultRepo.updateTokens(chapterId, 500, 1000);
    resultRepo.setQualityFlags(chapterId, ["prompt_leaked"]);

    resultRepo.resetForRerun(chapterId);
    const reset = resultRepo.getById(chapterId)!;
    expect(reset.status).toBe("pending");
    expect(reset.new_body).toBe("");
    expect(reset.new_words).toBe(0);
    expect(reset.prompt_tokens).toBe(0);
    expect(reset.completion_tokens).toBe(0);
    expect(JSON.parse(reset.quality_flags)).toEqual([]);
    expect(reset.possibly_affected).toBe(0);
  });

  test("countByStatus", () => {
    const ch2 = chapterRepo.create({ novelId, idx: 1, origTitle: "Ch2", origBody: "b", origWords: 1 });
    const ch3 = chapterRepo.create({ novelId, idx: 2, origTitle: "Ch3", origBody: "c", origWords: 1 });
    resultRepo.create({ chapterId, novelId });
    resultRepo.create({ chapterId: ch2.chapter_id, novelId });
    resultRepo.create({ chapterId: ch3.chapter_id, novelId });
    resultRepo.updateStatus(chapterId, "done");
    resultRepo.updateStatus(ch2.chapter_id, "done");
    resultRepo.updateStatus(ch3.chapter_id, "error");
    expect(resultRepo.countByStatus(novelId, "done")).toBe(2);
    expect(resultRepo.countByStatus(novelId, "error")).toBe(1);
    expect(resultRepo.countByStatus(novelId, "pending")).toBe(0);
  });

  test("hasTerminalStatus", () => {
    resultRepo.create({ chapterId, novelId });
    expect(resultRepo.hasTerminalStatus(chapterId)).toBe(false);
    resultRepo.updateStatus(chapterId, "processing");
    expect(resultRepo.hasTerminalStatus(chapterId)).toBe(false);
    resultRepo.updateStatus(chapterId, "done");
    expect(resultRepo.hasTerminalStatus(chapterId)).toBe(true);
  });

  test("delete result", () => {
    resultRepo.create({ chapterId, novelId });
    resultRepo.delete(chapterId);
    expect(resultRepo.getById(chapterId)).toBeUndefined();
  });
});
