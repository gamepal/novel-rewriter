/**
 * Ghost state self-healing per PRD §6.
 *
 * On sidecar startup, scan the database and reset:
 * - Novels in "processing" or "stopping" → "queued" / "pending"
 * - Results in "processing" → "pending"
 *
 * Based on single-instance assumption: restart = task interrupted.
 */

import type Database from "better-sqlite3";

export interface HealResult {
  novelsReset: number;
  resultsReset: number;
}

export function healGhostStates(db: Database.Database): HealResult {
  // Reset novels in processing → queued
  const novelProcessing = db
    .prepare(
      "UPDATE novels SET status = 'queued' WHERE status = 'processing'"
    )
    .run();

  // Reset novels in stopping → stopped (the stop was never completed)
  const novelStopping = db
    .prepare(
      "UPDATE novels SET status = 'stopped' WHERE status = 'stopping'"
    )
    .run();

  // Reset results in processing → pending
  const resultProcessing = db
    .prepare(
      "UPDATE results SET status = 'pending' WHERE status = 'processing'"
    )
    .run();

  return {
    novelsReset: novelProcessing.changes + novelStopping.changes,
    resultsReset: resultProcessing.changes,
  };
}
