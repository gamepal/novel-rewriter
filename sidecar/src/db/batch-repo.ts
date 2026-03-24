import type Database from "better-sqlite3";
import { randomUUID } from "crypto";

export interface BatchRow {
  id: string;
  created_at: string;
  current_index: number;
  total_novels: number;
}

export class BatchRepo {
  constructor(private db: Database.Database) {}

  create(totalNovels: number = 0): BatchRow {
    const id = randomUUID();
    this.db
      .prepare(
        "INSERT INTO batches (id, total_novels) VALUES (?, ?)"
      )
      .run(id, totalNovels);
    return this.getById(id)!;
  }

  getById(id: string): BatchRow | undefined {
    return this.db
      .prepare("SELECT * FROM batches WHERE id = ?")
      .get(id) as BatchRow | undefined;
  }

  listAll(): BatchRow[] {
    return this.db
      .prepare("SELECT * FROM batches ORDER BY created_at DESC")
      .all() as BatchRow[];
  }

  updateCurrentIndex(id: string, index: number): void {
    this.db
      .prepare("UPDATE batches SET current_index = ? WHERE id = ?")
      .run(index, id);
  }

  updateTotalNovels(id: string, total: number): void {
    this.db
      .prepare("UPDATE batches SET total_novels = ? WHERE id = ?")
      .run(total, id);
  }

  delete(id: string): void {
    this.db.prepare("DELETE FROM batches WHERE id = ?").run(id);
  }
}
