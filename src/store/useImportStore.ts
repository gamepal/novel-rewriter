import { create } from "zustand";

export interface ImportedChapter {
  title: string;
  body: string;
  words: number;
}

export interface ReplacementRule {
  from: string;
  to: string;
}

export interface NovelConfig {
  origTitle: string;
  newTitle: string;
  level: "light" | "medium" | "heavy";
  keepWordCount: boolean;
  keepPlot: boolean;
  keepStyle: boolean;
  synopsis: string;
  characterRules: ReplacementRule[];
  vocabularyRules: ReplacementRule[];
}

export interface ImportedNovel {
  fileName: string;
  chapters: ImportedChapter[];
  totalWords: number;
  avgWordsPerChapter: number;
  config: NovelConfig;
}

function defaultConfig(fileName: string): NovelConfig {
  const name = fileName.replace(/\.txt$/i, "");
  return {
    origTitle: name,
    newTitle: "",
    level: "medium",
    keepWordCount: true,
    keepPlot: true,
    keepStyle: true,
    synopsis: "",
    characterRules: [],
    vocabularyRules: [],
  };
}

interface ImportState {
  novels: ImportedNovel[];
  selectedNovelIdx: number;
  disclaimerChecked: boolean;
  addNovel: (novel: Omit<ImportedNovel, "config">) => void;
  removeNovel: (index: number) => void;
  clearNovels: () => void;
  selectNovel: (index: number) => void;
  updateConfig: (index: number, updates: Partial<NovelConfig>) => void;
  deleteChapter: (novelIdx: number, chapterIdx: number) => void;
  setDisclaimerChecked: (checked: boolean) => void;
}

export const useImportStore = create<ImportState>((set) => ({
  novels: [],
  selectedNovelIdx: 0,
  disclaimerChecked: false,
  addNovel: (novel) =>
    set((state) => ({
      novels: [
        ...state.novels,
        { ...novel, config: defaultConfig(novel.fileName) },
      ],
    })),
  removeNovel: (index) =>
    set((state) => ({
      novels: state.novels.filter((_, i) => i !== index),
      selectedNovelIdx: Math.min(
        state.selectedNovelIdx,
        Math.max(0, state.novels.length - 2)
      ),
    })),
  clearNovels: () => set({ novels: [], selectedNovelIdx: 0, disclaimerChecked: false }),
  selectNovel: (index) => set({ selectedNovelIdx: index }),
  updateConfig: (index, updates) =>
    set((state) => ({
      novels: state.novels.map((n, i) =>
        i === index ? { ...n, config: { ...n.config, ...updates } } : n
      ),
    })),
  deleteChapter: (novelIdx, chapterIdx) =>
    set((state) => ({
      novels: state.novels.map((n, i) => {
        if (i !== novelIdx) return n;
        const newChapters = n.chapters.filter((_, j) => j !== chapterIdx);
        const totalWords = newChapters.reduce((s, c) => s + c.words, 0);
        return {
          ...n,
          chapters: newChapters,
          totalWords,
          avgWordsPerChapter:
            newChapters.length > 0 ? Math.round(totalWords / newChapters.length) : 0,
        };
      }),
    })),
  setDisclaimerChecked: (disclaimerChecked) => set({ disclaimerChecked }),
}));
