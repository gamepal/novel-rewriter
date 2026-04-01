import type { ResultStatus } from "../db/result-repo.js";

/**
 * Valid transitions for chapter-level state machine.
 * Per PRD §4.1 (v4.6):
 * - pending → processing
 * - processing → done | review_final | error | skipped
 * - done → (terminal)
 * - review_final → pending (user triggers rerun)
 * - error → pending (user triggers rerun)
 * - skipped → (terminal)
 */
const VALID_TRANSITIONS: Record<ResultStatus, Set<ResultStatus>> = {
  pending: new Set(["processing"]),
  processing: new Set(["done", "review_final", "error", "skipped"]),
  done: new Set(), // terminal
  review_final: new Set(["pending"]), // rerun resets to pending
  error: new Set(["pending"]), // rerun resets to pending
  skipped: new Set(), // terminal
};

export class InvalidChapterTransitionError extends Error {
  constructor(
    public readonly from: ResultStatus,
    public readonly to: ResultStatus
  ) {
    super(`Invalid chapter status transition: ${from} → ${to}`);
    this.name = "InvalidChapterTransitionError";
  }
}

export function validateChapterTransition(
  from: ResultStatus,
  to: ResultStatus
): ResultStatus {
  const allowed = VALID_TRANSITIONS[from];
  if (!allowed || !allowed.has(to)) {
    throw new InvalidChapterTransitionError(from, to);
  }
  return to;
}

export function getValidChapterTransitions(
  from: ResultStatus
): ResultStatus[] {
  return [...(VALID_TRANSITIONS[from] ?? [])];
}

export function isValidChapterTransition(
  from: ResultStatus,
  to: ResultStatus
): boolean {
  return VALID_TRANSITIONS[from]?.has(to) ?? false;
}

export function isChapterTerminal(status: ResultStatus): boolean {
  return status === "done" || status === "skipped";
}

export function isChapterRerunnable(status: ResultStatus): boolean {
  return status === "review_final" || status === "error";
}
