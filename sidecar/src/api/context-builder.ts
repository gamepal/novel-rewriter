/**
 * Context builder for prompt assembly (PRD §7.1 step 3).
 *
 * Rule: Look back from current chapter to find the most recent chapter with
 * status "done" or "review_final", and extract the last 500 chars of its newBody.
 *
 * If there are error/skipped chapters between that done/review chapter and
 * the current chapter, use the nearest error/skipped chapter's preprocessedBody
 * (last 500 chars) instead, to maintain timeline continuity.
 *
 * If this is chapter 1 or no prior chapters have results, omit the context.
 */

import type Database from "better-sqlite3";

const CONTEXT_CHARS = 500;

export interface PreviousContext {
  /** The extracted context text (last 500 chars). Null if omitted. */
  text: string | null;
  /** Source of the context: "done_review" or "error_skipped" or null */
  source: "done_review" | "error_skipped" | null;
  /** Chapter ID the context was extracted from */
  sourceChapterId: string | null;
}

interface ChapterWithResult {
  chapter_id: string;
  idx: number;
  preprocessed_body: string;
  result_status: string | null;
  new_body: string | null;
}

/**
 * Build the previous context for a chapter at the given index.
 */
export function buildPreviousContext(
  db: Database.Database,
  novelId: string,
  currentIdx: number
): PreviousContext {
  // First chapter or idx 0 — no previous context
  if (currentIdx <= 0) {
    return { text: null, source: null, sourceChapterId: null };
  }

  // Get all chapters with their results that come before the current index
  const rows = db
    .prepare(
      `SELECT c.chapter_id, c.idx, c.preprocessed_body,
              r.status as result_status, r.new_body
       FROM chapters c
       LEFT JOIN results r ON c.chapter_id = r.chapter_id
       WHERE c.novel_id = ? AND c.idx < ?
       ORDER BY c.idx DESC`
    )
    .all(novelId, currentIdx) as ChapterWithResult[];

  if (rows.length === 0) {
    return { text: null, source: null, sourceChapterId: null };
  }

  // Find the most recent done/review chapter
  let doneReviewChapter: ChapterWithResult | null = null;
  let hasErrorSkippedBetween = false;

  for (const row of rows) {
    if (row.result_status === "done" || row.result_status === "review_final") {
      doneReviewChapter = row;
      break;
    }
    if (row.result_status === "error" || row.result_status === "skipped") {
      hasErrorSkippedBetween = true;
    }
  }

  // No done/review chapter found at all
  if (!doneReviewChapter) {
    // Check if there's any error/skipped chapter to use
    const nearestErrorSkipped = rows.find(
      (r) => r.result_status === "error" || r.result_status === "skipped"
    );
    if (nearestErrorSkipped) {
      return {
        text: extractLastChars(nearestErrorSkipped.preprocessed_body ?? "", CONTEXT_CHARS),
        source: "error_skipped",
        sourceChapterId: nearestErrorSkipped.chapter_id,
      };
    }
    return { text: null, source: null, sourceChapterId: null };
  }

  // If there are error/skipped chapters between the done/review chapter
  // and the current chapter, use the nearest error/skipped's preprocessedBody
  if (hasErrorSkippedBetween) {
    const nearestErrorSkipped = rows.find(
      (r) => r.result_status === "error" || r.result_status === "skipped"
    );
    if (nearestErrorSkipped) {
      return {
        text: extractLastChars(nearestErrorSkipped.preprocessed_body ?? "", CONTEXT_CHARS),
        source: "error_skipped",
        sourceChapterId: nearestErrorSkipped.chapter_id,
      };
    }
  }

  // Use the done/review chapter's newBody
  return {
    text: extractLastChars(doneReviewChapter.new_body ?? "", CONTEXT_CHARS),
    source: "done_review",
    sourceChapterId: doneReviewChapter.chapter_id,
  };
}

/**
 * Extract the last N characters from a string.
 */
function extractLastChars(text: string, n: number): string {
  const chars = [...text];
  if (chars.length <= n) return text;
  return chars.slice(-n).join("");
}
