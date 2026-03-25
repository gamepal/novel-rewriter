import { describe, test, expect } from "@jest/globals";
import {
  validateChapterTransition,
  getValidChapterTransitions,
  isValidChapterTransition,
  isChapterTerminal,
  isChapterRerunnable,
  InvalidChapterTransitionError,
} from "./chapter-state-machine.js";
import type { ResultStatus } from "../db/result-repo.js";

const ALL_STATUSES: ResultStatus[] = [
  "pending",
  "processing",
  "done",
  "review",
  "error",
  "skipped",
];

describe("Chapter state machine", () => {
  describe("valid transitions", () => {
    const validCases: [ResultStatus, ResultStatus][] = [
      ["pending", "processing"],
      ["processing", "done"],
      ["processing", "review"],
      ["processing", "error"],
      ["processing", "skipped"],
      ["review", "pending"],
      ["error", "pending"],
    ];

    test.each(validCases)("%s → %s is valid", (from, to) => {
      expect(validateChapterTransition(from, to)).toBe(to);
      expect(isValidChapterTransition(from, to)).toBe(true);
    });
  });

  describe("invalid transitions", () => {
    const invalidCases: [ResultStatus, ResultStatus][] = [
      // pending can only go to processing
      ["pending", "done"],
      ["pending", "error"],
      ["pending", "review"],
      ["pending", "skipped"],
      // processing cannot go back
      ["processing", "pending"],
      ["processing", "processing"],
      // done is terminal
      ["done", "pending"],
      ["done", "processing"],
      ["done", "review"],
      // skipped is terminal
      ["skipped", "pending"],
      ["skipped", "processing"],
      // review cannot go to processing directly
      ["review", "processing"],
      ["review", "done"],
      // error cannot go to processing directly
      ["error", "processing"],
      ["error", "done"],
    ];

    test.each(invalidCases)("%s → %s throws", (from, to) => {
      expect(() => validateChapterTransition(from, to)).toThrow(
        InvalidChapterTransitionError
      );
      expect(isValidChapterTransition(from, to)).toBe(false);
    });
  });

  describe("getValidChapterTransitions", () => {
    test("pending → only processing", () => {
      expect(getValidChapterTransitions("pending")).toEqual(["processing"]);
    });

    test("processing → 4 outcomes", () => {
      const t = getValidChapterTransitions("processing");
      expect(t.length).toBe(4);
      expect(t).toContain("done");
      expect(t).toContain("review");
      expect(t).toContain("error");
      expect(t).toContain("skipped");
    });

    test("done → no transitions (terminal)", () => {
      expect(getValidChapterTransitions("done")).toEqual([]);
    });

    test("skipped → no transitions (terminal)", () => {
      expect(getValidChapterTransitions("skipped")).toEqual([]);
    });

    test("review → pending only", () => {
      expect(getValidChapterTransitions("review")).toEqual(["pending"]);
    });

    test("error → pending only", () => {
      expect(getValidChapterTransitions("error")).toEqual(["pending"]);
    });
  });

  describe("isChapterTerminal", () => {
    test("done is terminal", () => expect(isChapterTerminal("done")).toBe(true));
    test("skipped is terminal", () =>
      expect(isChapterTerminal("skipped")).toBe(true));
    test("review is not terminal", () =>
      expect(isChapterTerminal("review")).toBe(false));
    test("error is not terminal", () =>
      expect(isChapterTerminal("error")).toBe(false));
    test("pending is not terminal", () =>
      expect(isChapterTerminal("pending")).toBe(false));
  });

  describe("isChapterRerunnable", () => {
    test("review is rerunnable", () =>
      expect(isChapterRerunnable("review")).toBe(true));
    test("error is rerunnable", () =>
      expect(isChapterRerunnable("error")).toBe(true));
    test("done is not rerunnable", () =>
      expect(isChapterRerunnable("done")).toBe(false));
    test("skipped is not rerunnable (per PRD)", () =>
      expect(isChapterRerunnable("skipped")).toBe(false));
    test("pending is not rerunnable", () =>
      expect(isChapterRerunnable("pending")).toBe(false));
  });

  test("all 6 statuses have defined transitions", () => {
    for (const status of ALL_STATUSES) {
      // Should not throw - just returns empty array for terminals
      expect(() => getValidChapterTransitions(status)).not.toThrow();
    }
  });

  test("error includes from/to states", () => {
    try {
      validateChapterTransition("done", "processing");
    } catch (e) {
      expect(e).toBeInstanceOf(InvalidChapterTransitionError);
      expect((e as InvalidChapterTransitionError).from).toBe("done");
      expect((e as InvalidChapterTransitionError).to).toBe("processing");
    }
  });
});
