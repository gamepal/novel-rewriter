import { describe, test, expect, afterEach } from "@jest/globals";
import { createDatabase, getTableNames } from "./index.js";
import { unlinkSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";

const __dirname2 = dirname(fileURLToPath(import.meta.url));

function tmpDb(): string {
  return resolve(__dirname2, `../../test-${randomUUID()}.db`);
}

const cleanupPaths: string[] = [];

afterEach(() => {
  for (const p of cleanupPaths) {
    for (const suffix of ["", "-wal", "-shm"]) {
      const f = p + suffix;
      if (existsSync(f)) unlinkSync(f);
    }
  }
  cleanupPaths.length = 0;
});

describe("Database initialization", () => {
  test("createDatabase creates all expected tables", () => {
    const dbPath = tmpDb();
    cleanupPaths.push(dbPath);
    const db = createDatabase(dbPath);
    const tables = getTableNames(db);
    expect(tables).toContain("configs");
    expect(tables).toContain("batches");
    expect(tables).toContain("novels");
    expect(tables).toContain("chapters");
    expect(tables).toContain("results");
    expect(tables).toContain("task_events");
    db.close();
  });

  test("WAL mode is enabled", () => {
    const dbPath = tmpDb();
    cleanupPaths.push(dbPath);
    const db = createDatabase(dbPath);
    const mode = db.pragma("journal_mode", { simple: true });
    expect(mode).toBe("wal");
    db.close();
  });

  test("foreign keys are enabled", () => {
    const dbPath = tmpDb();
    cleanupPaths.push(dbPath);
    const db = createDatabase(dbPath);
    const fk = db.pragma("foreign_keys", { simple: true });
    expect(fk).toBe(1);
    db.close();
  });

  test("can insert and read a config", () => {
    const dbPath = tmpDb();
    cleanupPaths.push(dbPath);
    const db = createDatabase(dbPath);
    db.prepare("INSERT INTO configs (key, value) VALUES (?, ?)").run(
      "provider",
      "anthropic"
    );
    const row = db
      .prepare("SELECT value FROM configs WHERE key = ?")
      .get("provider") as { value: string };
    expect(row.value).toBe("anthropic");
    db.close();
  });

  test("can insert a batch and novel with cascade delete", () => {
    const dbPath = tmpDb();
    cleanupPaths.push(dbPath);
    const db = createDatabase(dbPath);

    const batchId = randomUUID();
    const novelId = randomUUID();

    db.prepare("INSERT INTO batches (id, total_novels) VALUES (?, ?)").run(
      batchId,
      1
    );
    db.prepare(
      "INSERT INTO novels (id, batch_id, orig_title) VALUES (?, ?, ?)"
    ).run(novelId, batchId, "测试小说");

    // Verify insert
    const novel = db.prepare("SELECT * FROM novels WHERE id = ?").get(novelId) as any;
    expect(novel.orig_title).toBe("测试小说");
    expect(novel.status).toBe("queued");

    // Cascade delete
    db.prepare("DELETE FROM batches WHERE id = ?").run(batchId);
    const deleted = db.prepare("SELECT * FROM novels WHERE id = ?").get(novelId);
    expect(deleted).toBeUndefined();

    db.close();
  });

  test("novel status constraint works", () => {
    const dbPath = tmpDb();
    cleanupPaths.push(dbPath);
    const db = createDatabase(dbPath);

    const batchId = randomUUID();
    db.prepare("INSERT INTO batches (id, total_novels) VALUES (?, ?)").run(
      batchId,
      1
    );

    expect(() => {
      db.prepare(
        "INSERT INTO novels (id, batch_id, orig_title, status) VALUES (?, ?, ?, ?)"
      ).run(randomUUID(), batchId, "test", "invalid_status");
    }).toThrow();

    db.close();
  });

  test("schema is idempotent (can run twice)", () => {
    const dbPath = tmpDb();
    cleanupPaths.push(dbPath);
    const db = createDatabase(dbPath);
    // Second call should not throw
    const db2 = createDatabase(dbPath);
    const tables = getTableNames(db2);
    expect(tables.length).toBeGreaterThanOrEqual(5);
    db.close();
    db2.close();
  });
});
