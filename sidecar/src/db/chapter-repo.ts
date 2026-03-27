import type Database from "better-sqlite3";
import { randomUUID } from "crypto";

export interface ChapterRow {
  chapter_id: string;
  novel_id: string;
  source_chapter_id: string | null;
  derived_from: string; // JSON array
  idx: number;
  orig_title: string;
  preprocessed_title: string;
  orig_body: string;
  preprocessed_body: string;
  orig_words: number;
}

export interface CreateChapterParams {
  novelId: string;
  idx: number;
  origTitle: string;
  origBody: string;
  origWords: number;
  sourceChapterId?: string;
  derivedFrom?: string[];
}

export class ChapterRepo {
  constructor(private db: Database.Database) {}

  create(params: CreateChapterParams): ChapterRow {
    const chapterId = randomUUID();
    this.db
      .prepare(
        `INSERT INTO chapters (chapter_id, novel_id, source_chapter_id, derived_from, idx, orig_title, orig_body, orig_words)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        chapterId,
        params.novelId,
        params.sourceChapterId ?? null,
        JSON.stringify(params.derivedFrom ?? []),
        params.idx,
        params.origTitle,
        params.origBody,
        params.origWords
      );
    return this.getById(chapterId)!;
  }

  getById(chapterId: string): ChapterRow | undefined {
    return this.db
      .prepare("SELECT * FROM chapters WHERE chapter_id = ?")
      .get(chapterId) as ChapterRow | undefined;
  }

  listByNovel(novelId: string): ChapterRow[] {
    return this.db
      .prepare("SELECT * FROM chapters WHERE novel_id = ? ORDER BY idx")
      .all(novelId) as ChapterRow[];
  }

  updatePreprocessed(
    chapterId: string,
    preprocessedTitle: string,
    preprocessedBody: string
  ): void {
    this.db
      .prepare(
        "UPDATE chapters SET preprocessed_title = ?, preprocessed_body = ? WHERE chapter_id = ?"
      )
      .run(preprocessedTitle, preprocessedBody, chapterId);
  }

  updateIndex(chapterId: string, idx: number): void {
    this.db
      .prepare("UPDATE chapters SET idx = ? WHERE chapter_id = ?")
      .run(idx, chapterId);
  }

  updateOrigTitle(chapterId: string, title: string): void {
    this.db
      .prepare("UPDATE chapters SET orig_title = ? WHERE chapter_id = ?")
      .run(title, chapterId);
  }

  delete(chapterId: string): void {
    this.db
      .prepare("DELETE FROM chapters WHERE chapter_id = ?")
      .run(chapterId);
  }

  deleteByNovel(novelId: string): void {
    this.db
      .prepare("DELETE FROM chapters WHERE novel_id = ?")
      .run(novelId);
  }

  countByNovel(novelId: string): number {
    const row = this.db
      .prepare("SELECT COUNT(*) as cnt FROM chapters WHERE novel_id = ?")
      .get(novelId) as { cnt: number };
    return row.cnt;
  }

  getDerivedFrom(chapterId: string): string[] {
    const row = this.getById(chapterId);
    if (!row) return [];
    try {
      return JSON.parse(row.derived_from);
    } catch {
      return [];
    }
  }
}
