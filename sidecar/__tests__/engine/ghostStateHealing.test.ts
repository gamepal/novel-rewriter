/**
 * UT-10 幽灵状态自愈
 */
import { describe, test, expect, afterEach } from "@jest/globals";
import { randomUUID } from "crypto";
import { createDatabase } from "../../src/db/index.js";
import { healGhostStates } from "../../src/state/ghost-healer.js";
import { BatchRepo } from "../../src/db/batch-repo.js";
import { NovelRepo } from "../../src/db/novel-repo.js";
import { ChapterRepo } from "../../src/db/chapter-repo.js";
import { ResultRepo } from "../../src/db/result-repo.js";
import { unlinkSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname2 = dirname(fileURLToPath(import.meta.url));
const cleanupPaths: string[] = [];

function tmpDb() {
  const p = resolve(__dirname2, `../../test-ghost-${randomUUID()}.db`);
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

describe("UT-10 幽灵状态自愈", () => {
  test("TC-UT-10-01 processing 章节 → pending", () => {
    const db = createDatabase(tmpDb());
    const batchRepo = new BatchRepo(db);
    const novelRepo = new NovelRepo(db);
    const chapterRepo = new ChapterRepo(db);
    const resultRepo = new ResultRepo(db);

    const batch = batchRepo.create(1);
    const novel = novelRepo.create({ batchId: batch.id, origTitle: "测试" });
    const ch = chapterRepo.create({
      novelId: novel.id, idx: 0, origTitle: "第一章",
      origBody: "正文", origWords: 2,
    });
    resultRepo.create({ chapterId: ch.chapter_id, novelId: novel.id });
    resultRepo.updateStatus(ch.chapter_id, "processing");

    const result = healGhostStates(db);
    expect(result.resultsReset).toBeGreaterThanOrEqual(1);

    const updated = resultRepo.getById(ch.chapter_id);
    expect(updated?.status).toBe("pending");
    db.close();
  });

  test("TC-UT-10-02 processing 书 → queued", () => {
    const db = createDatabase(tmpDb());
    const batchRepo = new BatchRepo(db);
    const novelRepo = new NovelRepo(db);

    const batch = batchRepo.create(1);
    const novel = novelRepo.create({ batchId: batch.id, origTitle: "测试" });
    novelRepo.updateStatus(novel.id, "processing");

    const result = healGhostStates(db);
    expect(result.novelsReset).toBeGreaterThanOrEqual(1);

    const updated = novelRepo.getById(novel.id);
    expect(updated?.status).toBe("queued");
    db.close();
  });

  test("TC-UT-10-03 stopping 书 → stopped", () => {
    const db = createDatabase(tmpDb());
    const batchRepo = new BatchRepo(db);
    const novelRepo = new NovelRepo(db);

    const batch = batchRepo.create(1);
    const novel = novelRepo.create({ batchId: batch.id, origTitle: "测试" });
    novelRepo.updateStatus(novel.id, "processing");
    novelRepo.updateStatus(novel.id, "stopping");

    healGhostStates(db);

    const updated = novelRepo.getById(novel.id);
    expect(updated?.status).toBe("stopped");
    db.close();
  });

  test("TC-UT-10-04 已完成状态不被重置", () => {
    const db = createDatabase(tmpDb());
    const batchRepo = new BatchRepo(db);
    const novelRepo = new NovelRepo(db);
    const chapterRepo = new ChapterRepo(db);
    const resultRepo = new ResultRepo(db);

    const batch = batchRepo.create(1);
    const novel = novelRepo.create({ batchId: batch.id, origTitle: "测试" });
    // Use proper transition: queued → processing → done
    novelRepo.updateStatus(novel.id, "processing");
    novelRepo.updateStatus(novel.id, "done");

    const ch = chapterRepo.create({
      novelId: novel.id, idx: 0, origTitle: "第一章",
      origBody: "正文", origWords: 2,
    });
    resultRepo.create({ chapterId: ch.chapter_id, novelId: novel.id });
    resultRepo.updateStatus(ch.chapter_id, "done");

    healGhostStates(db);

    expect(novelRepo.getById(novel.id)?.status).toBe("done");
    expect(resultRepo.getById(ch.chapter_id)?.status).toBe("done");
    db.close();
  });

  test("TC-UT-10-05 consecutiveErrorCount 重启后恢复", () => {
    const dbPath = tmpDb();
    const db1 = createDatabase(dbPath);
    const batchRepo = new BatchRepo(db1);
    const novelRepo = new NovelRepo(db1);

    const batch = batchRepo.create(1);
    const novel = novelRepo.create({ batchId: batch.id, origTitle: "测试" });
    novelRepo.incrementConsecutiveErrorCount(novel.id);
    novelRepo.incrementConsecutiveErrorCount(novel.id);
    novelRepo.incrementConsecutiveErrorCount(novel.id);
    db1.close();

    // Simulate restart
    const db2 = createDatabase(dbPath);
    const novelRepo2 = new NovelRepo(db2);
    const reloaded = novelRepo2.getById(novel.id);
    expect(reloaded?.consecutive_error_count).toBe(3);
    db2.close();
  });

  test("TC-UT-10-06 WAL 模式已启用", () => {
    const db = createDatabase(tmpDb());
    const mode = db.pragma("journal_mode", { simple: true });
    expect(mode).toBe("wal");
    db.close();
  });
});
