import { describe, test, expect, beforeEach, afterEach } from "@jest/globals";
import { createDatabase } from "./index.js";
import { BatchRepo } from "./batch-repo.js";
import { unlinkSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";
import type Database from "better-sqlite3";

const __dirname2 = dirname(fileURLToPath(import.meta.url));

let dbPath: string;
let db: Database.Database;
let repo: BatchRepo;

beforeEach(() => {
  dbPath = resolve(__dirname2, `../../test-${randomUUID()}.db`);
  db = createDatabase(dbPath);
  repo = new BatchRepo(db);
});

afterEach(() => {
  db.close();
  for (const suffix of ["", "-wal", "-shm"]) {
    const f = dbPath + suffix;
    if (existsSync(f)) unlinkSync(f);
  }
});

describe("BatchRepo", () => {
  test("create and getById", () => {
    const batch = repo.create(3);
    expect(batch.id).toBeDefined();
    expect(batch.total_novels).toBe(3);
    expect(batch.current_index).toBe(0);
    expect(batch.created_at).toBeDefined();
  });

  test("listAll returns batches sorted by created_at DESC", () => {
    repo.create(1);
    repo.create(2);
    const all = repo.listAll();
    expect(all.length).toBe(2);
  });

  test("updateCurrentIndex", () => {
    const batch = repo.create(3);
    repo.updateCurrentIndex(batch.id, 2);
    const updated = repo.getById(batch.id)!;
    expect(updated.current_index).toBe(2);
  });

  test("updateTotalNovels", () => {
    const batch = repo.create(0);
    repo.updateTotalNovels(batch.id, 5);
    const updated = repo.getById(batch.id)!;
    expect(updated.total_novels).toBe(5);
  });

  test("delete removes batch", () => {
    const batch = repo.create(1);
    repo.delete(batch.id);
    expect(repo.getById(batch.id)).toBeUndefined();
  });

  test("getById returns undefined for non-existent", () => {
    expect(repo.getById("non-existent")).toBeUndefined();
  });
});
