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
  "review_final",
  "error",
  "skipped",
];

describe("Chapter state machine", () => {
  describe("valid transitions", () => {
    const validCases: [ResultStatus, ResultStatus][] = [
      ["pending", "processing"],
      ["processing", "done"],
      ["processing", "review_final"],
      ["processing", "error"],
      ["processing", "skipped"],
      ["review_final", "pending"],
      ["error", "pending"],
    ];

    test.each(validCases)("%s → %s is valid", (from, to) => {
      expect(validateChapterTransition(from, to)).toBe(to);
      expect(isValidChapterTransition(from, to)).toBe(true);
    });
  });

  describe("invalid transitions", () => {
    const invalidCases: [ResultStatus, ResultStatus][] = [
      ["pending", "done"],
      ["pending", "error"],
      ["pending", "review_final"],
      ["pending", "skipped"],
      ["processing", "pending"],
      ["processing", "processing"],
      ["done", "pending"],
      ["done", "processing"],
      ["done", "review_final"],
      ["skipped", "pending"],
      ["skipped", "processing"],
      ["review_final", "processing"],
      ["review_final", "done"],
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
      expect(t).toContain("review_final");
      expect(t).toContain("error");
      expect(t).toContain("skipped");
    });

    test("done → no transitions (terminal)", () => {
      expect(getValidChapterTransitions("done")).toEqual([]);
    });

    test("skipped → no transitions (terminal)", () => {
      expect(getValidChapterTransitions("skipped")).toEqual([]);
    });

    test("review_final → pending only", () => {
      expect(getValidChapterTransitions("review_final")).toEqual(["pending"]);
    });

    test("error → pending only", () => {
      expect(getValidChapterTransitions("error")).toEqual(["pending"]);
    });
  });

  describe("isChapterTerminal", () => {
    test("done is terminal", () => expect(isChapterTerminal("done")).toBe(true));
    test("skipped is terminal", () =>
      expect(isChapterTerminal("skipped")).toBe(true));
    test("review_final is not terminal", () =>
      expect(isChapterTerminal("review_final")).toBe(false));
    test("error is not terminal", () =>
      expect(isChapterTerminal("error")).toBe(false));
    test("pending is not terminal", () =>
      expect(isChapterTerminal("pending")).toBe(false));
  });

  describe("isChapterRerunnable", () => {
    test("review_final is rerunnable", () =>
      expect(isChapterRerunnable("review_final")).toBe(true));
    test("error is rerunnable", () =>
      expect(isChapterRerunnable("error")).toBe(true));
    test("done is not rerunnable", () =>
      expect(isChapterRerunnable("done")).toBe(false));
    test("skipped is not rerunnable", () =>
      expect(isChapterRerunnable("skipped")).toBe(false));
    test("pending is not rerunnable", () =>
      expect(isChapterRerunnable("pending")).toBe(false));
  });

  test("all 6 statuses have defined transitions", () => {
    for (const status of ALL_STATUSES) {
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
