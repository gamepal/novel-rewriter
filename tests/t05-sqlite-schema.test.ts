import { existsSync, readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { describe, test, expect } from "vitest";
import { execSync } from "child_process";

const __dirname2 = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname2, "..");
const sidecar = resolve(root, "sidecar");

describe("T05: SQLite schema design and initialization", () => {
  test("schema.sql exists", () => {
    expect(existsSync(resolve(sidecar, "src/db/schema.sql"))).toBe(true);
  });

  test("schema.sql contains all required tables", () => {
    const sql = readFileSync(
      resolve(sidecar, "src/db/schema.sql"),
      "utf-8"
    );
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS configs");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS batches");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS novels");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS chapters");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS results");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS task_events");
  });

  test("schema.sql has WAL comment", () => {
    const sql = readFileSync(
      resolve(sidecar, "src/db/schema.sql"),
      "utf-8"
    );
    expect(sql).toContain("WAL");
  });

  test("db/index.ts exists with createDatabase export", () => {
    const content = readFileSync(
      resolve(sidecar, "src/db/index.ts"),
      "utf-8"
    );
    expect(content).toContain("export function createDatabase");
    expect(content).toContain("journal_mode = WAL");
    expect(content).toContain("foreign_keys = ON");
  });

  test("sidecar DB tests pass", () => {
    execSync(
      'npx --node-options="--experimental-vm-modules" jest --config jest.config.js',
      { cwd: sidecar, encoding: "utf-8", timeout: 30000, stdio: "pipe" }
    );
  }, 30000);
});
