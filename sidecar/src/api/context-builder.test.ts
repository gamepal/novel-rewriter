import { describe, test, expect, beforeEach, afterEach } from "@jest/globals";
import { buildPreviousContext } from "./context-builder.js";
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
});

afterEach(() => {
  db.close();
  for (const suffix of ["", "-wal", "-shm"]) {
    const f = dbPath + suffix;
    if (existsSync(f)) unlinkSync(f);
  }
});

describe("buildPreviousContext", () => {
  test("chapter 0 (first) → no context", () => {
    chapterRepo.create({
      novelId,
      idx: 0,
      origTitle: "Ch1",
      origBody: "body",
      origWords: 4,
    });
    const ctx = buildPreviousContext(db, novelId, 0);
    expect(ctx.text).toBeNull();
    expect(ctx.source).toBeNull();
  });

  test("no prior chapters with results → no context", () => {
    const ch0 = chapterRepo.create({
      novelId,
      idx: 0,
      origTitle: "Ch1",
      origBody: "body1",
      origWords: 5,
    });
    chapterRepo.create({
      novelId,
      idx: 1,
      origTitle: "Ch2",
      origBody: "body2",
      origWords: 5,
    });
    // No results created
    const ctx = buildPreviousContext(db, novelId, 1);
    expect(ctx.text).toBeNull();
  });

  test("prior chapter done → uses newBody last 500 chars", () => {
    const ch0 = chapterRepo.create({
      novelId,
      idx: 0,
      origTitle: "Ch1",
      origBody: "orig",
      origWords: 4,
    });
    resultRepo.create({ chapterId: ch0.chapter_id, novelId });
    resultRepo.updateStatus(ch0.chapter_id, "done");
    resultRepo.updateBody(ch0.chapter_id, "改写后的内容非常精彩", 10, 5);

    const ctx = buildPreviousContext(db, novelId, 1);
    expect(ctx.text).toBe("改写后的内容非常精彩");
    expect(ctx.source).toBe("done_review");
    expect(ctx.sourceChapterId).toBe(ch0.chapter_id);
  });

  test("prior chapter review → uses newBody", () => {
    const ch0 = chapterRepo.create({
      novelId,
      idx: 0,
      origTitle: "Ch1",
      origBody: "orig",
      origWords: 4,
    });
    resultRepo.create({ chapterId: ch0.chapter_id, novelId });
    resultRepo.updateStatus(ch0.chapter_id, "review_final");
    resultRepo.updateBody(ch0.chapter_id, "review_final内容", 7, 25);

    const ctx = buildPreviousContext(db, novelId, 1);
    expect(ctx.text).toBe("review_final内容");
    expect(ctx.source).toBe("done_review");
  });

  test("error chapter between done and current → uses error's preprocessedBody", () => {
    // Ch0: done, Ch1: error, Ch2: current
    const ch0 = chapterRepo.create({
      novelId,
      idx: 0,
      origTitle: "Ch1",
      origBody: "orig0",
      origWords: 5,
    });
    const ch1 = chapterRepo.create({
      novelId,
      idx: 1,
      origTitle: "Ch2",
      origBody: "orig1",
      origWords: 5,
    });
    chapterRepo.updatePreprocessed(ch1.chapter_id, "处理后标题", "处理后正文内容");

    resultRepo.create({ chapterId: ch0.chapter_id, novelId });
    resultRepo.updateStatus(ch0.chapter_id, "done");
    resultRepo.updateBody(ch0.chapter_id, "done的改写内容", 7, 5);

    resultRepo.create({ chapterId: ch1.chapter_id, novelId });
    resultRepo.updateStatus(ch1.chapter_id, "error");

    const ctx = buildPreviousContext(db, novelId, 2);
    expect(ctx.text).toBe("处理后正文内容");
    expect(ctx.source).toBe("error_skipped");
    expect(ctx.sourceChapterId).toBe(ch1.chapter_id);
  });

  test("skipped chapter between done and current → uses skipped's preprocessedBody", () => {
    const ch0 = chapterRepo.create({
      novelId,
      idx: 0,
      origTitle: "Ch1",
      origBody: "orig",
      origWords: 4,
    });
    const ch1 = chapterRepo.create({
      novelId,
      idx: 1,
      origTitle: "Ch2",
      origBody: "skipped原文",
      origWords: 5,
    });
    chapterRepo.updatePreprocessed(ch1.chapter_id, "t", "替换后的跳过内容");

    resultRepo.create({ chapterId: ch0.chapter_id, novelId });
    resultRepo.updateStatus(ch0.chapter_id, "done");
    resultRepo.updateBody(ch0.chapter_id, "done内容", 4, 0);

    resultRepo.create({ chapterId: ch1.chapter_id, novelId });
    resultRepo.updateStatus(ch1.chapter_id, "skipped");

    const ctx = buildPreviousContext(db, novelId, 2);
    expect(ctx.source).toBe("error_skipped");
    expect(ctx.text).toBe("替换后的跳过内容");
  });

  test("only error/skipped before current, no done → uses error's preprocessedBody", () => {
    const ch0 = chapterRepo.create({
      novelId,
      idx: 0,
      origTitle: "Ch1",
      origBody: "orig0",
      origWords: 5,
    });
    chapterRepo.updatePreprocessed(ch0.chapter_id, "t", "错误章节替换后内容");

    resultRepo.create({ chapterId: ch0.chapter_id, novelId });
    resultRepo.updateStatus(ch0.chapter_id, "error");

    const ctx = buildPreviousContext(db, novelId, 1);
    expect(ctx.source).toBe("error_skipped");
    expect(ctx.text).toBe("错误章节替换后内容");
  });

  test("text extraction limited to 500 chars", () => {
    const longBody = "字".repeat(800);
    const ch0 = chapterRepo.create({
      novelId,
      idx: 0,
      origTitle: "Ch1",
      origBody: "orig",
      origWords: 4,
    });
    resultRepo.create({ chapterId: ch0.chapter_id, novelId });
    resultRepo.updateStatus(ch0.chapter_id, "done");
    resultRepo.updateBody(ch0.chapter_id, longBody, 800, 0);

    const ctx = buildPreviousContext(db, novelId, 1);
    expect([...ctx.text!].length).toBe(500);
  });

  test("consecutive done chapters → uses the nearest one", () => {
    // Ch0: done, Ch1: done, Ch2: current
    const ch0 = chapterRepo.create({
      novelId,
      idx: 0,
      origTitle: "Ch1",
      origBody: "o",
      origWords: 1,
    });
    const ch1 = chapterRepo.create({
      novelId,
      idx: 1,
      origTitle: "Ch2",
      origBody: "o",
      origWords: 1,
    });

    resultRepo.create({ chapterId: ch0.chapter_id, novelId });
    resultRepo.updateStatus(ch0.chapter_id, "done");
    resultRepo.updateBody(ch0.chapter_id, "第一章内容", 5, 0);

    resultRepo.create({ chapterId: ch1.chapter_id, novelId });
    resultRepo.updateStatus(ch1.chapter_id, "done");
    resultRepo.updateBody(ch1.chapter_id, "第二章内容", 5, 0);

    const ctx = buildPreviousContext(db, novelId, 2);
    expect(ctx.text).toBe("第二章内容");
    expect(ctx.sourceChapterId).toBe(ch1.chapter_id);
  });
});
