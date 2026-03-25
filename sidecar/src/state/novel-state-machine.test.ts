import { describe, test, expect } from "@jest/globals";
import {
  validateNovelTransition,
  getValidNovelTransitions,
  isValidNovelTransition,
  isNovelTerminal,
  isNovelPaused,
  InvalidNovelTransitionError,
} from "./novel-state-machine.js";
import type { NovelStatus } from "../db/novel-repo.js";

const ALL_STATUSES: NovelStatus[] = [
  "queued",
  "processing",
  "reprocessing",
  "paused_user",
  "paused_ratelimit",
  "paused_ratelimit_daily",
  "paused_auth",
  "paused_error",
  "paused_budget",
  "stopping",
  "stopped",
  "done",
];

describe("Novel state machine", () => {
  describe("valid transitions", () => {
    const validCases: [NovelStatus, NovelStatus][] = [
      // queued
      ["queued", "processing"],
      // processing
      ["processing", "paused_user"],
      ["processing", "paused_ratelimit"],
      ["processing", "paused_ratelimit_daily"],
      ["processing", "paused_auth"],
      ["processing", "paused_error"],
      ["processing", "paused_budget"],
      ["processing", "stopping"],
      ["processing", "done"],
      // reprocessing
      ["reprocessing", "done"],
      ["reprocessing", "stopped"],
      ["reprocessing", "paused_user"],
      ["reprocessing", "stopping"],
      // paused_* → processing
      ["paused_user", "processing"],
      ["paused_ratelimit", "processing"],
      ["paused_ratelimit_daily", "processing"],
      ["paused_auth", "processing"],
      ["paused_error", "processing"],
      ["paused_budget", "processing"],
      // paused_error → stopped
      ["paused_error", "stopped"],
      // stopping → stopped
      ["stopping", "stopped"],
      // stopped → reprocessing or queued (restart)
      ["stopped", "reprocessing"],
      ["stopped", "queued"],
      // done → reprocessing
      ["done", "reprocessing"],
    ];

    test.each(validCases)("%s → %s is valid", (from, to) => {
      expect(validateNovelTransition(from, to)).toBe(to);
      expect(isValidNovelTransition(from, to)).toBe(true);
    });
  });

  describe("invalid transitions", () => {
    const invalidCases: [NovelStatus, NovelStatus][] = [
      // queued cannot go to anything except processing
      ["queued", "done"],
      ["queued", "stopped"],
      ["queued", "paused_user"],
      // processing cannot go back to queued
      ["processing", "queued"],
      ["processing", "processing"],
      // done cannot go to processing directly
      ["done", "processing"],
      ["done", "queued"],
      ["done", "stopped"],
      // stopped cannot go to processing directly
      ["stopped", "processing"],
      ["stopped", "done"],
      // stopping cannot go to processing
      ["stopping", "processing"],
      ["stopping", "queued"],
      // paused_user cannot go to stopped directly
      ["paused_user", "stopped"],
      ["paused_user", "done"],
    ];

    test.each(invalidCases)("%s → %s throws", (from, to) => {
      expect(() => validateNovelTransition(from, to)).toThrow(
        InvalidNovelTransitionError
      );
      expect(isValidNovelTransition(from, to)).toBe(false);
    });
  });

  describe("getValidNovelTransitions", () => {
    test("queued has exactly 1 transition", () => {
      expect(getValidNovelTransitions("queued")).toEqual(["processing"]);
    });

    test("processing has 8 transitions", () => {
      const transitions = getValidNovelTransitions("processing");
      expect(transitions.length).toBe(8);
      expect(transitions).toContain("paused_user");
      expect(transitions).toContain("done");
      expect(transitions).toContain("stopping");
    });

    test("paused_error has 2 transitions", () => {
      const transitions = getValidNovelTransitions("paused_error");
      expect(transitions).toContain("processing");
      expect(transitions).toContain("stopped");
    });
  });

  describe("isNovelTerminal", () => {
    test("done is terminal", () => expect(isNovelTerminal("done")).toBe(true));
    test("stopped is terminal", () =>
      expect(isNovelTerminal("stopped")).toBe(true));
    test("processing is not terminal", () =>
      expect(isNovelTerminal("processing")).toBe(false));
    test("queued is not terminal", () =>
      expect(isNovelTerminal("queued")).toBe(false));
  });

  describe("isNovelPaused", () => {
    const pausedStatuses: NovelStatus[] = [
      "paused_user",
      "paused_ratelimit",
      "paused_ratelimit_daily",
      "paused_auth",
      "paused_error",
      "paused_budget",
    ];
    test.each(pausedStatuses)("%s is paused", (status) => {
      expect(isNovelPaused(status)).toBe(true);
    });

    const nonPausedStatuses: NovelStatus[] = [
      "queued",
      "processing",
      "reprocessing",
      "stopping",
      "stopped",
      "done",
    ];
    test.each(nonPausedStatuses)("%s is not paused", (status) => {
      expect(isNovelPaused(status)).toBe(false);
    });
  });

  test("all 12 statuses are covered in transitions", () => {
    for (const status of ALL_STATUSES) {
      const transitions = getValidNovelTransitions(status);
      expect(transitions.length).toBeGreaterThanOrEqual(1);
    }
  });

  test("error message includes from and to states", () => {
    try {
      validateNovelTransition("done", "queued");
    } catch (e) {
      expect(e).toBeInstanceOf(InvalidNovelTransitionError);
      expect((e as InvalidNovelTransitionError).from).toBe("done");
      expect((e as InvalidNovelTransitionError).to).toBe("queued");
      expect((e as Error).message).toContain("done");
      expect((e as Error).message).toContain("queued");
    }
  });
});
