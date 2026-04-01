import { describe, test, expect, beforeEach, afterEach } from "@jest/globals";
import {
  readCheckpoint,
  writeCheckpoint,
  hasCheckpointStatus,
  getCheckpointStatus,
  isTerminalStatus,
  getCheckpointPath,
} from "./checkpoint.js";
import { processChapter } from "./chapter-processor.js";
import type { ChapterProcessorConfig } from "./chapter-processor.js";
import { createDatabase } from "../db/index.js";
import { BatchRepo } from "../db/batch-repo.js";
import { NovelRepo } from "../db/novel-repo.js";
import { ChapterRepo } from "../db/chapter-repo.js";
import { ResultRepo } from "../db/result-repo.js";
import { unlinkSync, existsSync, mkdirSync, rmdirSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";
import type Database from "better-sqlite3";

const __dirname2 = dirname(fileURLToPath(import.meta.url));

let dbPath: string;
let db: Database.Database;
let dataDir: string;

function mockFetchSuccess(content: string) {
  return async (): Promise<Response> => {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { content }, finish_reason: "stop" }],
        usage: { prompt_tokens: 100, completion_tokens: 200 },
        model: "test",
      }),
      headers: new Headers(),
    } as Response;
  };
}

beforeEach(() => {
  const id = randomUUID();
  dataDir = resolve(__dirname2, `../../test-data-${id}`);
  mkdirSync(dataDir, { recursive: true });
  dbPath = resolve(dataDir, `test-${id}.db`);
  db = createDatabase(dbPath);
});

afterEach(() => {
  db.close();
  // Clean up test files
  const files = [dbPath, dbPath + "-wal", dbPath + "-shm"];
  // Also clean checkpoint files
  try {
    const { readdirSync } = require("fs");
    const dirFiles = readdirSync(dataDir);
    for (const f of dirFiles) {
      files.push(resolve(dataDir, f));
    }
  } catch { /* ignore */ }
  for (const f of files) {
    if (existsSync(f)) unlinkSync(f);
  }
  try { rmdirSync(dataDir); } catch { /* ignore */ }
});

describe("Checkpoint module", () => {
  test("isTerminalStatus identifies terminal statuses", () => {
    expect(isTerminalStatus("done")).toBe(true);
    expect(isTerminalStatus("review_final")).toBe(true);
    expect(isTerminalStatus("error")).toBe(true);
    expect(isTerminalStatus("skipped")).toBe(true);
    expect(isTerminalStatus("pending")).toBe(false);
    expect(isTerminalStatus("processing")).toBe(false);
  });

  test("readCheckpoint returns empty for non-existent file", () => {
    const cp = readCheckpoint(dataDir, "novel-123");
    expect(cp).toEqual({});
  });

  test("writeCheckpoint creates file and stores status", () => {
    writeCheckpoint(dataDir, "novel-1", "ch-1", "done");
    const cp = readCheckpoint(dataDir, "novel-1");
    expect(cp["ch-1"]).toBe("done");
  });

  test("writeCheckpoint merges with existing data", () => {
    writeCheckpoint(dataDir, "novel-1", "ch-1", "done");
    writeCheckpoint(dataDir, "novel-1", "ch-2", "error");
    const cp = readCheckpoint(dataDir, "novel-1");
    expect(cp["ch-1"]).toBe("done");
    expect(cp["ch-2"]).toBe("error");
  });

  test("hasCheckpointStatus returns correct boolean", () => {
    expect(hasCheckpointStatus(dataDir, "novel-1", "ch-1")).toBe(false);
    writeCheckpoint(dataDir, "novel-1", "ch-1", "done");
    expect(hasCheckpointStatus(dataDir, "novel-1", "ch-1")).toBe(true);
    expect(hasCheckpointStatus(dataDir, "novel-1", "ch-2")).toBe(false);
  });

  test("getCheckpointStatus returns status or null", () => {
    expect(getCheckpointStatus(dataDir, "novel-1", "ch-1")).toBeNull();
    writeCheckpoint(dataDir, "novel-1", "ch-1", "review_final");
    expect(getCheckpointStatus(dataDir, "novel-1", "ch-1")).toBe("review_final");
  });
});

describe("T65 - Checkpoint integration with processChapter", () => {
  test("processChapter writes checkpoint after done", async () => {
    const batchRepo = new BatchRepo(db);
    const novelRepo = new NovelRepo(db);
    const chapterRepo = new ChapterRepo(db);

    const batch = batchRepo.create(1);
    const novel = novelRepo.create({ batchId: batch.id, origTitle: "test" });
    const ch = chapterRepo.create({
      novelId: novel.id,
      idx: 0,
      origTitle: "Ch1",
      origBody: "这是正文内容用来测试章节处理功能。",
      origWords: 15,
    });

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
      dataDir,
      customFetch: mockFetchSuccess("　　改写后的内容" + "x".repeat(10)) as any,
    };

    const result = await processChapter(db, novel.id, ch.chapter_id, config);
    expect(result.outcome).toBe("done");

    // Checkpoint should be written
    const cpStatus = getCheckpointStatus(dataDir, novel.id, ch.chapter_id);
    expect(cpStatus).toBe("done");
  });

  test("processChapter skips chapter with existing checkpoint", async () => {
    const batchRepo = new BatchRepo(db);
    const novelRepo = new NovelRepo(db);
    const chapterRepo = new ChapterRepo(db);

    const batch = batchRepo.create(1);
    const novel = novelRepo.create({ batchId: batch.id, origTitle: "test" });
    const ch = chapterRepo.create({
      novelId: novel.id,
      idx: 0,
      origTitle: "Ch1",
      origBody: "这是正文内容用来测试章节处理功能。",
      origWords: 15,
    });

    // Pre-write checkpoint
    writeCheckpoint(dataDir, novel.id, ch.chapter_id, "done");

    let apiCalled = false;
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
      dataDir,
      customFetch: (async () => {
        apiCalled = true;
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "response" }, finish_reason: "stop" }],
            usage: { prompt_tokens: 100, completion_tokens: 200 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as any,
    };

    const result = await processChapter(db, novel.id, ch.chapter_id, config);
    expect(result.outcome).toBe("skipped");
    expect(result).toHaveProperty("reason", "检查点已有终态");
    expect(apiCalled).toBe(false); // API should NOT be called
  });

  test("checkpoint survives simulated restart (read after write)", () => {
    // Simulate: process writes checkpoint
    writeCheckpoint(dataDir, "novel-abc", "ch-001", "done");
    writeCheckpoint(dataDir, "novel-abc", "ch-002", "error");
    writeCheckpoint(dataDir, "novel-abc", "ch-003", "review_final");

    // Simulate restart: read checkpoint from disk
    const cp = readCheckpoint(dataDir, "novel-abc");
    expect(Object.keys(cp)).toHaveLength(3);
    expect(cp["ch-001"]).toBe("done");
    expect(cp["ch-002"]).toBe("error");
    expect(cp["ch-003"]).toBe("review_final");

    // ch-004 should not be in checkpoint (was mid-processing when "crash" happened)
    expect(cp["ch-004"]).toBeUndefined();
    expect(hasCheckpointStatus(dataDir, "novel-abc", "ch-004")).toBe(false);
  });
});
