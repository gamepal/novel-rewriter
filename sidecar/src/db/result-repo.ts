import type Database from "better-sqlite3";

export type ResultStatus =
  | "pending"
  | "processing"
  | "done"
  | "review_final"
  | "error"
  | "skipped";

export type FailureType =
  | "max_tokens"
  | "empty"
  | "truncated"
  | "api_error"
  | "word_count"
  | "quality";

export type QualityFlag =
  | "original_name_leaked"
  | "content_duplicated"
  | "prompt_leaked";

export interface ResultRow {
  chapter_id: string;
  novel_id: string;
  new_body: string;
  new_words: number;
  word_diff_pct: number;
  status: ResultStatus;
  request_retry_count: number;
  regen_retry_count: number;
  stop_reason: string | null;
  prompt_tokens: number;
  completion_tokens: number;
  error: string | null;
  failure_type: FailureType | null;
  quality_flags: string; // JSON array
  possibly_affected: number; // 0 or 1
}

export interface CreateResultParams {
  chapterId: string;
  novelId: string;
}

export class ResultRepo {
  constructor(private db: Database.Database) {}

  create(params: CreateResultParams): ResultRow {
    this.db
      .prepare(
        "INSERT INTO results (chapter_id, novel_id) VALUES (?, ?)"
      )
      .run(params.chapterId, params.novelId);
    return this.getById(params.chapterId)!;
  }

  getById(chapterId: string): ResultRow | undefined {
    return this.db
      .prepare("SELECT * FROM results WHERE chapter_id = ?")
      .get(chapterId) as ResultRow | undefined;
  }

  listByNovel(novelId: string): ResultRow[] {
    return this.db
      .prepare(
        `SELECT r.* FROM results r
         JOIN chapters c ON r.chapter_id = c.chapter_id
         WHERE r.novel_id = ?
         ORDER BY c.idx`
      )
      .all(novelId) as ResultRow[];
  }

  updateBody(
    chapterId: string,
    newBody: string,
    newWords: number,
    wordDiffPct: number
  ): void {
    this.db
      .prepare(
        "UPDATE results SET new_body = ?, new_words = ?, word_diff_pct = ? WHERE chapter_id = ?"
      )
      .run(newBody, newWords, wordDiffPct, chapterId);
  }

  updateStatus(chapterId: string, status: ResultStatus): void {
    this.db
      .prepare("UPDATE results SET status = ? WHERE chapter_id = ?")
      .run(status, chapterId);
  }

  updateStopReason(chapterId: string, stopReason: string): void {
    this.db
      .prepare("UPDATE results SET stop_reason = ? WHERE chapter_id = ?")
      .run(stopReason, chapterId);
  }

  updateTokens(
    chapterId: string,
    promptTokens: number,
    completionTokens: number
  ): void {
    this.db
      .prepare(
        "UPDATE results SET prompt_tokens = ?, completion_tokens = ? WHERE chapter_id = ?"
      )
      .run(promptTokens, completionTokens, chapterId);
  }

  incrementRequestRetryCount(chapterId: string): number {
    this.db
      .prepare(
        "UPDATE results SET request_retry_count = request_retry_count + 1 WHERE chapter_id = ?"
      )
      .run(chapterId);
    return this.getById(chapterId)?.request_retry_count ?? 0;
  }

  incrementRegenRetryCount(chapterId: string): number {
    this.db
      .prepare(
        "UPDATE results SET regen_retry_count = regen_retry_count + 1 WHERE chapter_id = ?"
      )
      .run(chapterId);
    return this.getById(chapterId)?.regen_retry_count ?? 0;
  }

  setError(
    chapterId: string,
    error: string,
    failureType: FailureType | null
  ): void {
    this.db
      .prepare(
        "UPDATE results SET error = ?, failure_type = ? WHERE chapter_id = ?"
      )
      .run(error, failureType, chapterId);
  }

  setQualityFlags(chapterId: string, flags: QualityFlag[]): void {
    this.db
      .prepare("UPDATE results SET quality_flags = ? WHERE chapter_id = ?")
      .run(JSON.stringify(flags), chapterId);
  }

  getQualityFlags(chapterId: string): QualityFlag[] {
    const row = this.getById(chapterId);
    if (!row) return [];
    try {
      return JSON.parse(row.quality_flags);
    } catch {
      return [];
    }
  }

  setPossiblyAffected(chapterId: string, affected: boolean): void {
    this.db
      .prepare(
        "UPDATE results SET possibly_affected = ? WHERE chapter_id = ?"
      )
      .run(affected ? 1 : 0, chapterId);
  }

  resetForRerun(chapterId: string): void {
    this.db
      .prepare(
        `UPDATE results SET
          status = 'pending', new_body = '', new_words = 0, word_diff_pct = 0,
          request_retry_count = 0, regen_retry_count = 0,
          stop_reason = NULL, prompt_tokens = 0, completion_tokens = 0,
          error = NULL, failure_type = NULL, quality_flags = '[]',
          possibly_affected = 0
         WHERE chapter_id = ?`
      )
      .run(chapterId);
  }

  countByStatus(novelId: string, status: ResultStatus): number {
    const row = this.db
      .prepare(
        "SELECT COUNT(*) as cnt FROM results WHERE novel_id = ? AND status = ?"
      )
      .get(novelId, status) as { cnt: number };
    return row.cnt;
  }

  hasTerminalStatus(chapterId: string): boolean {
    const row = this.getById(chapterId);
    if (!row) return false;
    return ["done", "review_final", "error", "skipped"].includes(row.status);
  }

  delete(chapterId: string): void {
    this.db
      .prepare("DELETE FROM results WHERE chapter_id = ?")
      .run(chapterId);
  }
}
