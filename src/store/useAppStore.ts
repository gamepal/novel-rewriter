import { create } from "zustand";

export type Step = 1 | 2 | 3;

interface AppState {
  currentStep: Step;
  settingsOpen: boolean;
  setStep: (step: Step) => void;
  openSettings: () => void;
  closeSettings: () => void;
}

export const useAppStore = create<AppState>((set) => ({
  currentStep: 1,
  settingsOpen: false,
  setStep: (step) => set({ currentStep: step }),
  openSettings: () => set({ settingsOpen: true }),
  closeSettings: () => set({ settingsOpen: false }),
}));
