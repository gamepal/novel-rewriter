/**
 * Chapter-level checkpoint per PRD §6.
 *
 * After each chapter completes, writes checkpoint_book{novelId}.json
 * to the data directory. On service restart, reads checkpoints to
 * skip chapters that already have terminal status.
 *
 * Format: { [chapterId]: "done" | "review_final" | "error" | "skipped" }
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "fs";
import { resolve, dirname } from "path";

export type TerminalStatus = "done" | "review_final" | "error" | "skipped";

export interface ChapterCheckpoint {
  [chapterId: string]: TerminalStatus;
}

const TERMINAL_STATUSES = new Set<string>(["done", "review_final", "error", "skipped"]);

export function isTerminalStatus(status: string): status is TerminalStatus {
  return TERMINAL_STATUSES.has(status);
}

/**
 * Get the checkpoint file path for a novel.
 */
export function getCheckpointPath(dataDir: string, novelId: string): string {
  return resolve(dataDir, `checkpoint_book${novelId}.json`);
}

/**
 * Read the checkpoint file for a novel.
 * Returns empty object if file doesn't exist.
 */
export function readCheckpoint(dataDir: string, novelId: string): ChapterCheckpoint {
  const filePath = getCheckpointPath(dataDir, novelId);
  if (!existsSync(filePath)) {
    return {};
  }
  try {
    const content = readFileSync(filePath, "utf-8");
    return JSON.parse(content);
  } catch {
    return {};
  }
}

/**
 * Write a chapter's terminal status to the checkpoint file.
 * Merges with existing checkpoint data.
 */
export function writeCheckpoint(
  dataDir: string,
  novelId: string,
  chapterId: string,
  status: TerminalStatus
): void {
  const dir = dirname(getCheckpointPath(dataDir, novelId));
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }

  const existing = readCheckpoint(dataDir, novelId);
  existing[chapterId] = status;

  const filePath = getCheckpointPath(dataDir, novelId);
  writeFileSync(filePath, JSON.stringify(existing, null, 2), "utf-8");
}

/**
 * Check if a chapter has a terminal status in the checkpoint.
 */
export function hasCheckpointStatus(
  dataDir: string,
  novelId: string,
  chapterId: string
): boolean {
  const checkpoint = readCheckpoint(dataDir, novelId);
  return chapterId in checkpoint;
}

/**
 * Get a chapter's status from the checkpoint, or null if not found.
 */
export function getCheckpointStatus(
  dataDir: string,
  novelId: string,
  chapterId: string
): TerminalStatus | null {
  const checkpoint = readCheckpoint(dataDir, novelId);
  return checkpoint[chapterId] ?? null;
}
