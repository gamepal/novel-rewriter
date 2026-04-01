/**
 * .txt streaming export per PRD §5.
 *
 * - review_final chapters: first line = system prompt with deviation info
 * - error chapters: placeholder text "【本章改写失败，请人工处理】"
 * - stopped novels: only export processed chapters (not pending)
 * - File naming: "{改写书名}_改写版.txt"; fallback to "{原书名}_改写版.txt"
 */

import type Database from "better-sqlite3";

export type ExportMode = "all" | "done_only";

export interface ExportOptions {
  novelId: string;
  mode: ExportMode;
}

interface ChapterForExport {
  chapter_id: string;
  idx: number;
  preprocessed_title: string;
  orig_words: number;
  result_status: string | null;
  new_body: string | null;
  new_words: number | null;
  word_diff_pct: number | null;
}

/**
 * Generate export content as a string.
 * In production, this could be a stream; for now, returns full content.
 */
export function generateExportContent(
  db: Database.Database,
  options: ExportOptions
): string {
  const { novelId, mode } = options;

  const chapters = db
    .prepare(
      `SELECT c.chapter_id, c.idx, c.preprocessed_title, c.orig_words,
              r.status as result_status, r.new_body, r.new_words, r.word_diff_pct
       FROM chapters c
       LEFT JOIN results r ON c.chapter_id = r.chapter_id
       WHERE c.novel_id = ?
       ORDER BY c.idx`
    )
    .all(novelId) as ChapterForExport[];

  const parts: string[] = [];

  for (const ch of chapters) {
    // In done_only mode, skip non-done chapters
    if (mode === "done_only" && ch.result_status !== "done") {
      continue;
    }

    // Skip pending chapters (stopped novel scenario)
    if (ch.result_status === "pending" || ch.result_status === null) {
      continue;
    }

    // Chapter title (preprocessed = hard-replaced, not AI-rewritten)
    parts.push(ch.preprocessed_title || `第${ch.idx + 1}章`);
    parts.push("");

    switch (ch.result_status) {
      case "done":
        parts.push(ch.new_body ?? "");
        break;

      case "review_final": {
        // Insert system prompt on first line
        const pct = ch.word_diff_pct?.toFixed(1) ?? "?";
        const sign = (ch.word_diff_pct ?? 0) >= 0 ? "+" : "";
        const prompt = `【系统提示：本章需人工确认】字数偏差 ${sign}${pct}%，原文 ${ch.orig_words.toLocaleString()} 字 / 改写 ${(ch.new_words ?? 0).toLocaleString()} 字`;
        parts.push(prompt);
        parts.push(ch.new_body ?? "");
        break;
      }

      case "error":
        parts.push("【本章改写失败，请人工处理】");
        break;

      case "skipped":
        // Include skipped chapters with a note
        parts.push("【本章已跳过（正文为空）】");
        break;

      default:
        break;
    }

    parts.push(""); // blank line between chapters
  }

  return parts.join("\n");
}

/**
 * Generate the export filename.
 */
export function getExportFilename(
  db: Database.Database,
  novelId: string
): string {
  const novel = db
    .prepare("SELECT new_title, orig_title FROM novels WHERE id = ?")
    .get(novelId) as { new_title: string; orig_title: string } | undefined;

  if (!novel) return "未知书名_改写版.txt";

  const title = novel.new_title || novel.orig_title;
  return `${title}_改写版.txt`;
}

/**
 * Generate a snapshot of chapters [startIdx, endIdx) for a novel.
 * Used for mid-processing snapshots every 50 chapters.
 */
export function generateSnapshotContent(
  db: Database.Database,
  novelId: string,
  startIdx: number,
  endIdx: number
): string {
  const rows = db
    .prepare(
      `SELECT c.chapter_id, c.idx, c.preprocessed_title, c.orig_words,
              r.status as result_status, r.new_body, r.new_words, r.word_diff_pct
       FROM chapters c
       LEFT JOIN results r ON c.chapter_id = r.chapter_id
       WHERE c.novel_id = ? AND c.idx >= ? AND c.idx < ?
       ORDER BY c.idx`
    )
    .all(novelId, startIdx, endIdx) as ChapterForExport[];

  const parts: string[] = [];
  for (const ch of rows) {
    const title = ch.preprocessed_title || `第${ch.idx + 1}章`;
    parts.push(title);
    parts.push("");

    if (ch.result_status === "done" || ch.result_status === "review_final") {
      if (ch.result_status === "review_final") {
        parts.push("【系统提示：本章需人工确认】");
      }
      parts.push(ch.new_body ?? "");
    } else if (ch.result_status === "error") {
      parts.push("【本章改写失败】");
    } else {
      parts.push("【未处理】");
    }
    parts.push("");
  }

  return parts.join("\n");
}

/**
 * Get the snapshot filename for a range of chapters.
 */
export function getSnapshotFilename(
  db: Database.Database,
  novelId: string,
  startIdx: number,
  endIdx: number
): string {
  const novel = db
    .prepare("SELECT new_title, orig_title FROM novels WHERE id = ?")
    .get(novelId) as { new_title: string; orig_title: string } | undefined;

  const title = novel?.new_title || novel?.orig_title || "未知书名";
  const startNum = String(startIdx + 1).padStart(3, "0");
  const endNum = String(endIdx).padStart(3, "0");
  return `${title}_第${startNum}-${endNum}章_快照.txt`;
}
