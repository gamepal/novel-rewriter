/**
 * T48 — Batch progress display: store tests for batch tracking state.
 */
import { describe, test, expect, beforeEach } from "vitest";
import { useProcessStore } from "../src/store/useProcessStore";

beforeEach(() => {
  // Reset store to initial state
  useProcessStore.setState({
    novelId: null,
    novelStatus: null,
    chapters: [],
    selectedChapterId: null,
    totalPromptTokens: 0,
    totalCompletionTokens: 0,
    batchId: null,
    batchNovelInfos: [],
    currentNovelIndex: 0,
    totalNovels: 0,
  });
});

describe("T48 - Batch progress store", () => {
  test("setBatchInfo stores batch id, novel infos, and totalNovels", () => {
    const { setBatchInfo } = useProcessStore.getState();
    setBatchInfo("batch-1", [
      { novelId: "n1", title: "Book 1" },
      { novelId: "n2", title: "Book 2" },
      { novelId: "n3", title: "Book 3" },
    ]);

    const state = useProcessStore.getState();
    expect(state.batchId).toBe("batch-1");
    expect(state.batchNovelInfos).toHaveLength(3);
    expect(state.totalNovels).toBe(3);
    expect(state.batchNovelInfos[0].title).toBe("Book 1");
    expect(state.batchNovelInfos[2].novelId).toBe("n3");
  });

  test("setCurrentNovelIndex updates the active novel index", () => {
    const { setBatchInfo, setCurrentNovelIndex } = useProcessStore.getState();
    setBatchInfo("batch-1", [
      { novelId: "n1", title: "Book 1" },
      { novelId: "n2", title: "Book 2" },
    ]);

    setCurrentNovelIndex(0);
    expect(useProcessStore.getState().currentNovelIndex).toBe(0);

    setCurrentNovelIndex(1);
    expect(useProcessStore.getState().currentNovelIndex).toBe(1);
  });

  test("initial batch state is empty", () => {
    const state = useProcessStore.getState();
    expect(state.batchId).toBeNull();
    expect(state.batchNovelInfos).toEqual([]);
    expect(state.currentNovelIndex).toBe(0);
    expect(state.totalNovels).toBe(0);
  });

  test("batch progress can be derived from store state", () => {
    const { setBatchInfo, setCurrentNovelIndex } = useProcessStore.getState();
    setBatchInfo("batch-1", [
      { novelId: "n1", title: "Book 1" },
      { novelId: "n2", title: "Book 2" },
      { novelId: "n3", title: "Book 3" },
    ]);
    setCurrentNovelIndex(1);

    const state = useProcessStore.getState();
    // "第 2 本 / 共 3 本" display logic
    const displayIndex = state.currentNovelIndex + 1;
    const displayTotal = state.totalNovels;
    const currentTitle = state.batchNovelInfos[state.currentNovelIndex]?.title;

    expect(displayIndex).toBe(2);
    expect(displayTotal).toBe(3);
    expect(currentTitle).toBe("Book 2");
  });
});
