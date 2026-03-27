import { create } from "zustand";

export type ChapterStatus =
  | "pending"
  | "processing"
  | "done"
  | "review"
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

interface ProcessState {
  novelId: string | null;
  novelStatus: NovelProcessStatus | null;
  chapters: ChapterInfo[];
  selectedChapterId: string | null;
  totalPromptTokens: number;
  totalCompletionTokens: number;

  setNovelId: (id: string) => void;
  setNovelStatus: (status: NovelProcessStatus) => void;
  setChapters: (chapters: ChapterInfo[]) => void;
  updateChapter: (chapterId: string, updates: Partial<ChapterInfo>) => void;
  selectChapter: (chapterId: string) => void;
  setTokenCounts: (prompt: number, completion: number) => void;
}

export const useProcessStore = create<ProcessState>((set) => ({
  novelId: null,
  novelStatus: null,
  chapters: [],
  selectedChapterId: null,
  totalPromptTokens: 0,
  totalCompletionTokens: 0,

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
}));
