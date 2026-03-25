import type { NovelStatus } from "../db/novel-repo.js";

/**
 * Valid transitions for the novel-level state machine.
 * Key: current state, Value: set of valid target states.
 *
 * Transitions per PRD §4.2:
 * - queued → processing
 * - processing → paused_user | paused_ratelimit | paused_ratelimit_daily |
 *                paused_auth | paused_error | paused_budget | stopping | done
 * - reprocessing → done | stopped | paused_user | paused_ratelimit |
 *                  paused_ratelimit_daily | paused_auth | paused_error | paused_budget | stopping
 * - paused_user → processing
 * - paused_ratelimit → processing
 * - paused_ratelimit_daily → processing
 * - paused_auth → processing
 * - paused_error → processing | stopped
 * - paused_budget → processing
 * - stopping → stopped
 * - stopped → reprocessing | queued (重新开始)
 * - done → reprocessing
 */
const VALID_TRANSITIONS: Record<NovelStatus, Set<NovelStatus>> = {
  queued: new Set(["processing"]),
  processing: new Set([
    "paused_user",
    "paused_ratelimit",
    "paused_ratelimit_daily",
    "paused_auth",
    "paused_error",
    "paused_budget",
    "stopping",
    "done",
  ]),
  reprocessing: new Set([
    "done",
    "stopped",
    "paused_user",
    "paused_ratelimit",
    "paused_ratelimit_daily",
    "paused_auth",
    "paused_error",
    "paused_budget",
    "stopping",
  ]),
  paused_user: new Set(["processing"]),
  paused_ratelimit: new Set(["processing"]),
  paused_ratelimit_daily: new Set(["processing"]),
  paused_auth: new Set(["processing"]),
  paused_error: new Set(["processing", "stopped"]),
  paused_budget: new Set(["processing"]),
  stopping: new Set(["stopped"]),
  stopped: new Set(["reprocessing", "queued"]),
  done: new Set(["reprocessing"]),
};

export class InvalidNovelTransitionError extends Error {
  constructor(
    public readonly from: NovelStatus,
    public readonly to: NovelStatus
  ) {
    super(`Invalid novel status transition: ${from} → ${to}`);
    this.name = "InvalidNovelTransitionError";
  }
}

/**
 * Validate and return the target status if the transition is valid.
 * Throws InvalidNovelTransitionError for invalid transitions.
 */
export function validateNovelTransition(
  from: NovelStatus,
  to: NovelStatus
): NovelStatus {
  const allowed = VALID_TRANSITIONS[from];
  if (!allowed || !allowed.has(to)) {
    throw new InvalidNovelTransitionError(from, to);
  }
  return to;
}

/**
 * Get all valid target states from a given state.
 */
export function getValidNovelTransitions(from: NovelStatus): NovelStatus[] {
  return [...(VALID_TRANSITIONS[from] ?? [])];
}

/**
 * Check if a transition is valid without throwing.
 */
export function isValidNovelTransition(
  from: NovelStatus,
  to: NovelStatus
): boolean {
  return VALID_TRANSITIONS[from]?.has(to) ?? false;
}

/**
 * Check if a novel status is a terminal state (no further transitions possible
 * except reprocessing from done/stopped).
 */
export function isNovelTerminal(status: NovelStatus): boolean {
  return status === "done" || status === "stopped";
}

/**
 * Check if a novel status is a paused state.
 */
export function isNovelPaused(status: NovelStatus): boolean {
  return status.startsWith("paused_");
}
