import { describe, test, expect, beforeEach, afterEach } from "@jest/globals";
import { createDatabase } from "./index.js";
import { BatchRepo } from "./batch-repo.js";
import { NovelRepo } from "./novel-repo.js";
import { ChapterRepo } from "./chapter-repo.js";
import { unlinkSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";
import type Database from "better-sqlite3";

const __dirname2 = dirname(fileURLToPath(import.meta.url));

let dbPath: string;
let db: Database.Database;
let chapterRepo: ChapterRepo;
let novelId: string;

beforeEach(() => {
  dbPath = resolve(__dirname2, `../../test-${randomUUID()}.db`);
  db = createDatabase(dbPath);
  const batchRepo = new BatchRepo(db);
  const novelRepo = new NovelRepo(db);
  const batch = batchRepo.create(1);
  const novel = novelRepo.create({ batchId: batch.id, origTitle: "test" });
  novelId = novel.id;
  chapterRepo = new ChapterRepo(db);
});

afterEach(() => {
  db.close();
  for (const suffix of ["", "-wal", "-shm"]) {
    const f = dbPath + suffix;
    if (existsSync(f)) unlinkSync(f);
  }
});

describe("ChapterRepo", () => {
  test("create and getById", () => {
    const ch = chapterRepo.create({
      novelId,
      idx: 0,
      origTitle: "第一章",
      origBody: "正文内容",
      origWords: 4,
    });
    expect(ch.chapter_id).toBeDefined();
    expect(ch.novel_id).toBe(novelId);
    expect(ch.orig_title).toBe("第一章");
    expect(ch.orig_words).toBe(4);
    expect(ch.preprocessed_title).toBe("");
    expect(ch.preprocessed_body).toBe("");
  });

  test("listByNovel returns chapters ordered by idx", () => {
    chapterRepo.create({ novelId, idx: 2, origTitle: "Ch3", origBody: "", origWords: 0 });
    chapterRepo.create({ novelId, idx: 0, origTitle: "Ch1", origBody: "", origWords: 0 });
    chapterRepo.create({ novelId, idx: 1, origTitle: "Ch2", origBody: "", origWords: 0 });
    const list = chapterRepo.listByNovel(novelId);
    expect(list.map((c) => c.orig_title)).toEqual(["Ch1", "Ch2", "Ch3"]);
  });

  test("updatePreprocessed", () => {
    const ch = chapterRepo.create({ novelId, idx: 0, origTitle: "原标题", origBody: "原文", origWords: 2 });
    chapterRepo.updatePreprocessed(ch.chapter_id, "新标题", "替换后正文");
    const updated = chapterRepo.getById(ch.chapter_id)!;
    expect(updated.preprocessed_title).toBe("新标题");
    expect(updated.preprocessed_body).toBe("替换后正文");
  });

  test("updateIndex", () => {
    const ch = chapterRepo.create({ novelId, idx: 0, origTitle: "t", origBody: "", origWords: 0 });
    chapterRepo.updateIndex(ch.chapter_id, 5);
    expect(chapterRepo.getById(ch.chapter_id)!.idx).toBe(5);
  });

  test("updateOrigTitle", () => {
    const ch = chapterRepo.create({ novelId, idx: 0, origTitle: "old", origBody: "", origWords: 0 });
    chapterRepo.updateOrigTitle(ch.chapter_id, "new title");
    expect(chapterRepo.getById(ch.chapter_id)!.orig_title).toBe("new title");
  });

  test("delete single chapter", () => {
    const ch = chapterRepo.create({ novelId, idx: 0, origTitle: "t", origBody: "", origWords: 0 });
    chapterRepo.delete(ch.chapter_id);
    expect(chapterRepo.getById(ch.chapter_id)).toBeUndefined();
  });

  test("deleteByNovel removes all chapters for a novel", () => {
    chapterRepo.create({ novelId, idx: 0, origTitle: "a", origBody: "", origWords: 0 });
    chapterRepo.create({ novelId, idx: 1, origTitle: "b", origBody: "", origWords: 0 });
    chapterRepo.deleteByNovel(novelId);
    expect(chapterRepo.listByNovel(novelId).length).toBe(0);
  });

  test("countByNovel", () => {
    chapterRepo.create({ novelId, idx: 0, origTitle: "a", origBody: "", origWords: 0 });
    chapterRepo.create({ novelId, idx: 1, origTitle: "b", origBody: "", origWords: 0 });
    expect(chapterRepo.countByNovel(novelId)).toBe(2);
  });

  test("derivedFrom lineage", () => {
    const parentIds = [randomUUID(), randomUUID()];
    const ch = chapterRepo.create({
      novelId,
      idx: 0,
      origTitle: "merged",
      origBody: "merged body",
      origWords: 10,
      sourceChapterId: parentIds[0],
      derivedFrom: parentIds,
    });
    expect(ch.source_chapter_id).toBe(parentIds[0]);
    expect(chapterRepo.getDerivedFrom(ch.chapter_id)).toEqual(parentIds);
  });

  test("getById returns undefined for non-existent", () => {
    expect(chapterRepo.getById("non-existent")).toBeUndefined();
  });
});
