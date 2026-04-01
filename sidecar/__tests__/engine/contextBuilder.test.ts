/**
 * UT-08 上下文构建
 */
import { describe, test, expect, afterEach } from "@jest/globals";
import { randomUUID } from "crypto";
import { createDatabase } from "../../src/db/index.js";
import { BatchRepo } from "../../src/db/batch-repo.js";
import { NovelRepo } from "../../src/db/novel-repo.js";
import { ChapterRepo } from "../../src/db/chapter-repo.js";
import { ResultRepo } from "../../src/db/result-repo.js";
import { buildPreviousContext } from "../../src/api/context-builder.js";
import { unlinkSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname2 = dirname(fileURLToPath(import.meta.url));
const cleanupPaths: string[] = [];

function tmpDb() {
  const p = resolve(__dirname2, `../../test-ctx-${randomUUID()}.db`);
  cleanupPaths.push(p);
  return p;
}

afterEach(() => {
  for (const p of cleanupPaths) {
    for (const suffix of ["", "-wal", "-shm"]) {
      const f = p + suffix;
      if (existsSync(f)) unlinkSync(f);
    }
  }
  cleanupPaths.length = 0;
});

function setupNovel() {
  const db = createDatabase(tmpDb());
  const batchRepo = new BatchRepo(db);
  const novelRepo = new NovelRepo(db);
  const chapterRepo = new ChapterRepo(db);
  const resultRepo = new ResultRepo(db);

  const batch = batchRepo.create(1);
  const novel = novelRepo.create({ batchId: batch.id, origTitle: "测试" });
  return { db, novel, chapterRepo, resultRepo };
}

describe("UT-08 上下文构建", () => {
  test("TC-UT-08-01 第1章省略前情模块", () => {
    const { db, novel, chapterRepo } = setupNovel();
    chapterRepo.create({ novelId: novel.id, idx: 0, origTitle: "第一章", origBody: "正文", origWords: 2 });
    const ctx = buildPreviousContext(db, novel.id, 0);
    expect(ctx.text).toBeNull();
    db.close();
  });

  test("TC-UT-08-02 前置 done 取 newBody 末500字", () => {
    const { db, novel, chapterRepo, resultRepo } = setupNovel();
    const longBody = "长文".repeat(300); // 600 chars
    const ch0 = chapterRepo.create({ novelId: novel.id, idx: 0, origTitle: "第一章", origBody: "原文", origWords: 2 });
    resultRepo.create({ chapterId: ch0.chapter_id, novelId: novel.id });
    resultRepo.updateStatus(ch0.chapter_id, "done");
    resultRepo.updateBody(ch0.chapter_id, longBody, 600, 0);
    chapterRepo.create({ novelId: novel.id, idx: 1, origTitle: "第二章", origBody: "正文", origWords: 2 });

    const ctx = buildPreviousContext(db, novel.id, 1);
    expect(ctx.text).not.toBeNull();
    expect(ctx.text!.length).toBeLessThanOrEqual(500);
    expect(ctx.text!.length).toBeGreaterThan(0);
    expect(ctx.source).toBe("done_review");
    db.close();
  });

  test("TC-UT-08-04 前置 error 取 preprocessedBody 末500字", () => {
    const { db, novel, chapterRepo, resultRepo } = setupNovel();
    const ch0 = chapterRepo.create({ novelId: novel.id, idx: 0, origTitle: "第一章", origBody: "原文内容预处理后", origWords: 8 });
    chapterRepo.updatePreprocessed(ch0.chapter_id, "第一章", "预处理后的正文内容");
    resultRepo.create({ chapterId: ch0.chapter_id, novelId: novel.id });
    resultRepo.updateStatus(ch0.chapter_id, "error");
    chapterRepo.create({ novelId: novel.id, idx: 1, origTitle: "第二章", origBody: "正文", origWords: 2 });

    const ctx = buildPreviousContext(db, novel.id, 1);
    expect(ctx.text).not.toBeNull();
    expect(ctx.source).toBe("error_skipped");
    db.close();
  });

  test("TC-UT-08-07 全部前置均为 error → 取 preprocessedBody", () => {
    const { db, novel, chapterRepo, resultRepo } = setupNovel();
    const ch0 = chapterRepo.create({ novelId: novel.id, idx: 0, origTitle: "第一章", origBody: "原文", origWords: 2 });
    chapterRepo.updatePreprocessed(ch0.chapter_id, "第一章", "预处理正文");
    resultRepo.create({ chapterId: ch0.chapter_id, novelId: novel.id });
    resultRepo.updateStatus(ch0.chapter_id, "error");
    chapterRepo.create({ novelId: novel.id, idx: 1, origTitle: "第二章", origBody: "正文", origWords: 2 });

    const ctx = buildPreviousContext(db, novel.id, 1);
    expect(ctx.text).not.toBeNull();
    expect(ctx.source).toBe("error_skipped");
    db.close();
  });
});
