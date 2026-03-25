import { create } from "zustand";

export interface ImportedChapter {
  title: string;
  body: string;
  words: number;
}

export interface ImportedNovel {
  fileName: string;
  chapters: ImportedChapter[];
  totalWords: number;
  avgWordsPerChapter: number;
}

interface ImportState {
  novels: ImportedNovel[];
  addNovel: (novel: ImportedNovel) => void;
  removeNovel: (index: number) => void;
  clearNovels: () => void;
}

export const useImportStore = create<ImportState>((set) => ({
  novels: [],
  addNovel: (novel) =>
    set((state) => ({ novels: [...state.novels, novel] })),
  removeNovel: (index) =>
    set((state) => ({
      novels: state.novels.filter((_, i) => i !== index),
    })),
  clearNovels: () => set({ novels: [] }),
}));
