import { create } from "zustand";

export type ChapterStatus =
  | "pending"
  | "processing"
  | "done"
  | "review_final"
  | "error"
  | "skipped";

export interface ChapterInfo {
  chapterId: string;
  idx: number;
  title: string;
  origWords: number;
  newWords: number;
  status: ChapterStatus;
  qualityFlags: string[];
}

export type NovelProcessStatus =
  | "queued"
  | "processing"
  | "reprocessing"
  | "paused_user"
  | "paused_ratelimit"
  | "paused_ratelimit_daily"
  | "paused_auth"
  | "paused_error"
  | "paused_budget"
  | "stopping"
  | "stopped"
  | "done";

export interface BatchNovelInfo {
  novelId: string;
  title: string;
  status?: string;
}

interface ProcessState {
  novelId: string | null;
  novelStatus: NovelProcessStatus | null;
  chapters: ChapterInfo[];
  selectedChapterId: string | null;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  batchId: string | null;
  batchNovelInfos: BatchNovelInfo[];
  currentNovelIndex: number;
  totalNovels: number;

  setNovelId: (id: string) => void;
  setNovelStatus: (status: NovelProcessStatus) => void;
  setChapters: (chapters: ChapterInfo[]) => void;
  updateChapter: (chapterId: string, updates: Partial<ChapterInfo>) => void;
  selectChapter: (chapterId: string | null) => void;
  setTokenCounts: (prompt: number, completion: number) => void;
  setBatchInfo: (batchId: string, novelInfos: BatchNovelInfo[]) => void;
  setCurrentNovelIndex: (index: number) => void;
  updateBatchNovelStatus: (novelId: string, status: string) => void;
}

export const useProcessStore = create<ProcessState>((set) => ({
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

  setNovelId: (novelId) => set({ novelId }),
  setNovelStatus: (novelStatus) => set({ novelStatus }),
  setChapters: (chapters) => set({ chapters }),
  updateChapter: (chapterId, updates) =>
    set((state) => ({
      chapters: state.chapters.map((ch) =>
        ch.chapterId === chapterId ? { ...ch, ...updates } : ch
      ),
    })),
  selectChapter: (selectedChapterId) => set({ selectedChapterId }),
  setTokenCounts: (totalPromptTokens, totalCompletionTokens) =>
    set({ totalPromptTokens, totalCompletionTokens }),
  setBatchInfo: (batchId, batchNovelInfos) =>
    set({ batchId, batchNovelInfos, totalNovels: batchNovelInfos.length }),
  setCurrentNovelIndex: (currentNovelIndex) => set({ currentNovelIndex }),
  updateBatchNovelStatus: (novelId, status) =>
    set((state) => ({
      batchNovelInfos: state.batchNovelInfos.map((info) =>
        info.novelId === novelId ? { ...info, status } : info
      ),
    })),
}));
