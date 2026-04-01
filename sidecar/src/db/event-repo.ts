import type Database from "better-sqlite3";
import { randomUUID } from "crypto";

export type EventType =
  | "chapter_started"
  | "chapter_succeeded"
  | "chapter_review_final"
  | "chapter_failed"
  | "chapter_skipped"
  | "chapter_regen_error"
  | "novel_paused"
  | "novel_resumed"
  | "novel_stopped"
  | "novel_completed"
  | "export_requested";

export interface TaskEventRow {
  id: string;
  novel_task_id: string;
  chapter_id: string | null;
  event_type: EventType;
  timestamp: string;
  meta: string; // JSON
}

export interface CreateEventParams {
  novelTaskId: string;
  eventType: EventType;
  chapterId?: string;
  meta?: object;
}

export class EventRepo {
  constructor(private db: Database.Database) {}

  create(params: CreateEventParams): TaskEventRow {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO task_events (id, novel_task_id, chapter_id, event_type, meta)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(
        id,
        params.novelTaskId,
        params.chapterId ?? null,
        params.eventType,
        JSON.stringify(params.meta ?? {})
      );
    return this.getById(id)!;
  }

  getById(id: string): TaskEventRow | undefined {
    return this.db
      .prepare("SELECT * FROM task_events WHERE id = ?")
      .get(id) as TaskEventRow | undefined;
  }

  listByNovel(novelTaskId: string): TaskEventRow[] {
    return this.db
      .prepare(
        "SELECT * FROM task_events WHERE novel_task_id = ? ORDER BY timestamp"
      )
      .all(novelTaskId) as TaskEventRow[];
  }

  listByChapter(chapterId: string): TaskEventRow[] {
    return this.db
      .prepare(
        "SELECT * FROM task_events WHERE chapter_id = ? ORDER BY timestamp"
      )
      .all(chapterId) as TaskEventRow[];
  }

  listByType(
    novelTaskId: string,
    eventType: EventType
  ): TaskEventRow[] {
    return this.db
      .prepare(
        "SELECT * FROM task_events WHERE novel_task_id = ? AND event_type = ? ORDER BY timestamp"
      )
      .all(novelTaskId, eventType) as TaskEventRow[];
  }

  countByNovel(novelTaskId: string): number {
    const row = this.db
      .prepare(
        "SELECT COUNT(*) as cnt FROM task_events WHERE novel_task_id = ?"
      )
      .get(novelTaskId) as { cnt: number };
    return row.cnt;
  }

  deleteByNovel(novelTaskId: string): void {
    this.db
      .prepare("DELETE FROM task_events WHERE novel_task_id = ?")
      .run(novelTaskId);
  }
}
