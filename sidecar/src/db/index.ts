import Database from "better-sqlite3";
import { readFileSync, mkdirSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname2 = dirname(fileURLToPath(import.meta.url));
// In compiled dist/, schema.sql is copied alongside the JS files.
// In source src/, it lives next to the TS files. Check both locations.
const SCHEMA_PATH = (() => {
  const candidate = resolve(__dirname2, "schema.sql");
  if (existsSync(candidate)) return candidate;
  // Fallback: source location relative to dist/db/ → ../../src/db/schema.sql
  const srcCandidate = resolve(__dirname2, "..", "..", "src", "db", "schema.sql");
  if (existsSync(srcCandidate)) return srcCandidate;
  return candidate; // will throw a readable error if neither exists
})();

export function createDatabase(dbPath: string): Database.Database {
  // Ensure the parent directory exists before opening the database
  const dbDir = dirname(dbPath);
  if (!existsSync(dbDir)) {
    mkdirSync(dbDir, { recursive: true });
  }

  const db = new Database(dbPath);

  // Enable WAL mode for concurrent read/write (required per PRD §11)
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");

  // Initialize schema
  const schema = readFileSync(SCHEMA_PATH, "utf-8");
  db.exec(schema);

  return db;
}

export function getTableNames(db: Database.Database): string[] {
  const rows = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
    )
    .all() as { name: string }[];
  return rows.map((r) => r.name);
}
