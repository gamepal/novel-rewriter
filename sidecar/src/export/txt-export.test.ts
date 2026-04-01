import { describe, test, expect, beforeEach, afterEach } from "@jest/globals";
import { generateExportContent, getExportFilename } from "./txt-export.js";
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
  const novel = novelRepo.create({
    batchId: batch.id,
    origTitle: "原书名",
    newTitle: "改写书名",
  });
  novelId = novel.id;
});

afterEach(() => {
  db.close();
  for (const suffix of ["", "-wal", "-shm"]) {
    const f = dbPath + suffix;
    if (existsSync(f)) unlinkSync(f);
  }
});

function addChapter(idx: number, title: string, body: string, status: string, newBody?: string) {
  const ch = chapterRepo.create({
    novelId,
    idx,
    origTitle: title,
    origBody: body,
    origWords: body.length,
  });
  chapterRepo.updatePreprocessed(ch.chapter_id, title, body);
  resultRepo.create({ chapterId: ch.chapter_id, novelId });
  resultRepo.updateStatus(ch.chapter_id, status as any);
  if (newBody) {
    resultRepo.updateBody(ch.chapter_id, newBody, newBody.length, 0);
  }
  return ch;
}

describe("generateExportContent", () => {
  test("exports done chapters with title and body", () => {
    addChapter(0, "第一章 开始", "原文", "done", "　　改写后的正文内容");
    const content = generateExportContent(db, { novelId, mode: "all" });
    expect(content).toContain("第一章 开始");
    expect(content).toContain("改写后的正文内容");
  });

  test("review_final chapters have system prompt on first line", () => {
    const ch = addChapter(0, "第一章", "原文", "review_final", "改写内容");
    resultRepo.updateBody(ch.chapter_id, "改写内容", 4, 18.2);
    const content = generateExportContent(db, { novelId, mode: "all" });
    expect(content).toContain("系统提示");
    expect(content).toContain("人工确认");
    expect(content).toContain("改写内容");
  });

  test("error chapters have placeholder text", () => {
    addChapter(0, "第一章", "原文", "error");
    const content = generateExportContent(db, { novelId, mode: "all" });
    expect(content).toContain("本章改写失败，请人工处理");
  });

  test("skipped chapters have note", () => {
    addChapter(0, "第一章", "", "skipped");
    const content = generateExportContent(db, { novelId, mode: "all" });
    expect(content).toContain("已跳过");
  });

  test("pending chapters are excluded (stopped novel)", () => {
    addChapter(0, "第一章", "原文", "done", "改写后");
    const ch = chapterRepo.create({
      novelId,
      idx: 1,
      origTitle: "第二章",
      origBody: "pending body",
      origWords: 10,
    });
    // No result for ch2 → pending/null
    const content = generateExportContent(db, { novelId, mode: "all" });
    expect(content).toContain("第一章");
    expect(content).not.toContain("第二章");
  });

  test("done_only mode excludes review_final/error", () => {
    addChapter(0, "第一章", "o", "done", "改写后");
    addChapter(1, "第二章", "o", "review_final", "review_final内容");
    addChapter(2, "第三章", "o", "error");
    const content = generateExportContent(db, { novelId, mode: "done_only" });
    expect(content).toContain("第一章");
    expect(content).not.toContain("第二章");
    expect(content).not.toContain("第三章");
  });
});

describe("getExportFilename", () => {
  test("uses new_title when available", () => {
    expect(getExportFilename(db, novelId)).toBe("改写书名_改写版.txt");
  });

  test("falls back to orig_title when new_title is empty", () => {
    db.prepare("UPDATE novels SET new_title = '' WHERE id = ?").run(novelId);
    expect(getExportFilename(db, novelId)).toBe("原书名_改写版.txt");
  });

  test("fallback for unknown novel", () => {
    expect(getExportFilename(db, "non-existent")).toBe("未知书名_改写版.txt");
  });
});
