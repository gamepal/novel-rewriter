import { describe, test, expect, beforeEach, afterEach } from "@jest/globals";
import { createDatabase } from "./index.js";
import { BatchRepo } from "./batch-repo.js";
import { NovelRepo } from "./novel-repo.js";
import { ChapterRepo } from "./chapter-repo.js";
import { EventRepo } from "./event-repo.js";
import type { EventType } from "./event-repo.js";
import { unlinkSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";
import type Database from "better-sqlite3";

const __dirname2 = dirname(fileURLToPath(import.meta.url));

let dbPath: string;
let db: Database.Database;
let eventRepo: EventRepo;
let novelId: string;
let chapterId: string;

beforeEach(() => {
  dbPath = resolve(__dirname2, `../../test-${randomUUID()}.db`);
  db = createDatabase(dbPath);
  const batchRepo = new BatchRepo(db);
  const novelRepo = new NovelRepo(db);
  const chapterRepo = new ChapterRepo(db);
  eventRepo = new EventRepo(db);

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

const ALL_EVENT_TYPES: EventType[] = [
  "chapter_started",
  "chapter_succeeded",
  "chapter_review_final",
  "chapter_failed",
  "chapter_skipped",
  "novel_paused",
  "novel_resumed",
  "novel_stopped",
  "novel_completed",
  "export_requested",
];

describe("EventRepo", () => {
  test("create chapter-level event", () => {
    const event = eventRepo.create({
      novelTaskId: novelId,
      eventType: "chapter_started",
      chapterId,
      meta: { startedAt: "2026-01-01" },
    });
    expect(event.id).toBeDefined();
    expect(event.novel_task_id).toBe(novelId);
    expect(event.chapter_id).toBe(chapterId);
    expect(event.event_type).toBe("chapter_started");
    expect(JSON.parse(event.meta)).toEqual({ startedAt: "2026-01-01" });
    expect(event.timestamp).toBeDefined();
  });

  test("create novel-level event (no chapterId)", () => {
    const event = eventRepo.create({
      novelTaskId: novelId,
      eventType: "novel_paused",
      meta: { reason: "user" },
    });
    expect(event.chapter_id).toBeNull();
    expect(event.event_type).toBe("novel_paused");
  });

  test("all 10 event types can be inserted", () => {
    for (const eventType of ALL_EVENT_TYPES) {
      const event = eventRepo.create({
        novelTaskId: novelId,
        eventType,
        chapterId: eventType.startsWith("chapter_") ? chapterId : undefined,
      });
      expect(event.event_type).toBe(eventType);
    }
    expect(eventRepo.countByNovel(novelId)).toBe(ALL_EVENT_TYPES.length);
  });

  test("listByNovel returns events in timestamp order", () => {
    eventRepo.create({ novelTaskId: novelId, eventType: "chapter_started", chapterId });
    eventRepo.create({ novelTaskId: novelId, eventType: "chapter_succeeded", chapterId });
    eventRepo.create({ novelTaskId: novelId, eventType: "novel_completed" });
    const events = eventRepo.listByNovel(novelId);
    expect(events.length).toBe(3);
    expect(events[0].event_type).toBe("chapter_started");
    expect(events[2].event_type).toBe("novel_completed");
  });

  test("listByChapter", () => {
    eventRepo.create({ novelTaskId: novelId, eventType: "chapter_started", chapterId });
    eventRepo.create({ novelTaskId: novelId, eventType: "chapter_succeeded", chapterId });
    eventRepo.create({ novelTaskId: novelId, eventType: "novel_paused" }); // no chapter
    const events = eventRepo.listByChapter(chapterId);
    expect(events.length).toBe(2);
  });

  test("listByType", () => {
    eventRepo.create({ novelTaskId: novelId, eventType: "chapter_started", chapterId });
    eventRepo.create({ novelTaskId: novelId, eventType: "chapter_failed", chapterId });
    eventRepo.create({ novelTaskId: novelId, eventType: "chapter_started", chapterId });
    const started = eventRepo.listByType(novelId, "chapter_started");
    expect(started.length).toBe(2);
    const failed = eventRepo.listByType(novelId, "chapter_failed");
    expect(failed.length).toBe(1);
  });

  test("countByNovel", () => {
    eventRepo.create({ novelTaskId: novelId, eventType: "chapter_started", chapterId });
    eventRepo.create({ novelTaskId: novelId, eventType: "novel_completed" });
    expect(eventRepo.countByNovel(novelId)).toBe(2);
  });

  test("deleteByNovel", () => {
    eventRepo.create({ novelTaskId: novelId, eventType: "chapter_started", chapterId });
    eventRepo.create({ novelTaskId: novelId, eventType: "novel_completed" });
    eventRepo.deleteByNovel(novelId);
    expect(eventRepo.countByNovel(novelId)).toBe(0);
  });

  test("invalid event type throws constraint error", () => {
    expect(() => {
      db.prepare(
        "INSERT INTO task_events (id, novel_task_id, event_type) VALUES (?, ?, ?)"
      ).run(randomUUID(), novelId, "invalid_type");
    }).toThrow();
  });

  test("cascade: deleting novel removes events", () => {
    eventRepo.create({ novelTaskId: novelId, eventType: "chapter_started", chapterId });
    db.prepare("DELETE FROM novels WHERE id = ?").run(novelId);
    expect(eventRepo.countByNovel(novelId)).toBe(0);
  });
});
