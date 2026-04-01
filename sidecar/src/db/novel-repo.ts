import type Database from "better-sqlite3";
import { randomUUID } from "crypto";

export type NovelStatus =
  | "queued"
  | "processing"
  | "reprocessing"
  | "paused_user"
  | "paused_ratelimit"
  | "paused_ratelimit_daily"
  | "paused_auth"
  | "paused_error"
  | "paused_budget"
  | "stopping"
  | "stopped"
  | "done";

export interface NovelRow {
  id: string;
  batch_id: string;
  sort_order: number;
  orig_title: string;
  new_title: string;
  total_chapters: number;
  status: NovelStatus;
  rerun_queue: string; // JSON array of chapterIds
  consecutive_error_count: number;
  token_budget: number | null;
  config_snapshot: string; // JSON object
  done_count: number;
  review_final_count: number;
  error_count: number;
  skipped_count: number;
  total_prompt_tokens: number;
  total_completion_tokens: number;
  rolling_context: string; // JSON: { characterStates: string, plotSummaries: string[] }
}

export interface CreateNovelParams {
  batchId: string;
  origTitle: string;
  newTitle?: string;
  sortOrder?: number;
  tokenBudget?: number;
  configSnapshot?: object;
}

export class NovelRepo {
  constructor(private db: Database.Database) {}

  create(params: CreateNovelParams): NovelRow {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO novels (id, batch_id, sort_order, orig_title, new_title, token_budget, config_snapshot)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        params.batchId,
        params.sortOrder ?? 0,
        params.origTitle,
        params.newTitle ?? "",
        params.tokenBudget ?? null,
        JSON.stringify(params.configSnapshot ?? {})
      );
    return this.getById(id)!;
  }

  getById(id: string): NovelRow | undefined {
    return this.db
      .prepare("SELECT * FROM novels WHERE id = ?")
      .get(id) as NovelRow | undefined;
  }

  listByBatch(batchId: string): NovelRow[] {
    return this.db
      .prepare("SELECT * FROM novels WHERE batch_id = ? ORDER BY sort_order")
      .all(batchId) as NovelRow[];
  }

  updateStatus(id: string, status: NovelStatus): void {
    this.db
      .prepare("UPDATE novels SET status = ? WHERE id = ?")
      .run(status, id);
  }

  updateTotalChapters(id: string, count: number): void {
    this.db
      .prepare("UPDATE novels SET total_chapters = ? WHERE id = ?")
      .run(count, id);
  }

  updateConfigSnapshot(id: string, snapshot: object): void {
    this.db
      .prepare("UPDATE novels SET config_snapshot = ? WHERE id = ?")
      .run(JSON.stringify(snapshot), id);
  }

  incrementConsecutiveErrorCount(id: string): number {
    this.db
      .prepare(
        "UPDATE novels SET consecutive_error_count = consecutive_error_count + 1 WHERE id = ?"
      )
      .run(id);
    const row = this.getById(id);
    return row?.consecutive_error_count ?? 0;
  }

  resetConsecutiveErrorCount(id: string): void {
    this.db
      .prepare("UPDATE novels SET consecutive_error_count = 0 WHERE id = ?")
      .run(id);
  }

  getRerunQueue(id: string): string[] {
    const row = this.getById(id);
    if (!row) return [];
    try {
      return JSON.parse(row.rerun_queue);
    } catch {
      return [];
    }
  }

  addToRerunQueue(id: string, chapterId: string): void {
    const queue = this.getRerunQueue(id);
    if (!queue.includes(chapterId)) {
      queue.push(chapterId);
      this.db
        .prepare("UPDATE novels SET rerun_queue = ? WHERE id = ?")
        .run(JSON.stringify(queue), id);
    }
  }

  removeFromRerunQueue(id: string, chapterId: string): void {
    const queue = this.getRerunQueue(id).filter((c) => c !== chapterId);
    this.db
      .prepare("UPDATE novels SET rerun_queue = ? WHERE id = ?")
      .run(JSON.stringify(queue), id);
  }

  updateTokenBudget(id: string, budget: number | null): void {
    this.db
      .prepare("UPDATE novels SET token_budget = ? WHERE id = ?")
      .run(budget, id);
  }

  incrementCounts(
    id: string,
    field: "done_count" | "review_final_count" | "error_count" | "skipped_count"
  ): void {
    this.db
      .prepare(`UPDATE novels SET ${field} = ${field} + 1 WHERE id = ?`)
      .run(id);
  }

  addTokens(id: string, promptTokens: number, completionTokens: number): void {
    this.db
      .prepare(
        `UPDATE novels SET
          total_prompt_tokens = total_prompt_tokens + ?,
          total_completion_tokens = total_completion_tokens + ?
         WHERE id = ?`
      )
      .run(promptTokens, completionTokens, id);
  }

  updateRollingContext(id: string, context: string): void {
    this.db
      .prepare("UPDATE novels SET rolling_context = ? WHERE id = ?")
      .run(context, id);
  }

  delete(id: string): void {
    this.db.prepare("DELETE FROM novels WHERE id = ?").run(id);
  }
}
