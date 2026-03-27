import { create } from "zustand";

export type ProviderName = "anthropic" | "deepseek" | "qwen" | "kimi";
export type RewriteLevel = "light" | "medium" | "heavy";

interface ProviderInfo {
  name: ProviderName;
  displayName: string;
  models: string[];
  baseUrl: string;
}

export const PROVIDERS: ProviderInfo[] = [
  {
    name: "anthropic",
    displayName: "Anthropic (Claude)",
    models: ["claude-sonnet-4-5-20250514", "claude-opus-4-5-20250409", "claude-sonnet-4-20250514"],
    baseUrl: "https://api.anthropic.com",
  },
  {
    name: "deepseek",
    displayName: "深度求索 (DeepSeek)",
    models: ["deepseek-chat", "deepseek-reasoner"],
    baseUrl: "https://api.deepseek.com",
  },
  {
    name: "qwen",
    displayName: "阿里云 (通义千问)",
    models: ["qwen-max", "qwen2.5-72b-instruct", "qwen-plus"],
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
  },
  {
    name: "kimi",
    displayName: "月之暗面 (Kimi)",
    models: ["kimi-k2.5", "moonshot-v1-32k", "moonshot-v1-128k"],
    baseUrl: "https://api.moonshot.ai/v1",
  },
];

interface SettingsState {
  provider: ProviderName;
  model: string;
  apiKeyMasked: string;
  defaultLevel: RewriteLevel;
  defaultChapterRegex: string;
  tokenBudget: number | null;
  loaded: boolean;
  setProvider: (provider: ProviderName) => void;
  setModel: (model: string) => void;
  setApiKeyMasked: (masked: string) => void;
  setDefaultLevel: (level: RewriteLevel) => void;
  setDefaultChapterRegex: (regex: string) => void;
  setTokenBudget: (budget: number | null) => void;
  loadFromBackend: () => Promise<void>;
}

export const useSettingsStore = create<SettingsState>((set) => ({
  provider: "anthropic",
  model: "claude-sonnet-4-5-20250514",
  apiKeyMasked: "",
  defaultLevel: "medium",
  defaultChapterRegex: String.raw`^[\s　]*(第[零〇一二三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟\d]+[章节回卷集][\s　]*.*?)$`,
  tokenBudget: null,
  loaded: false,
  setProvider: (provider) => {
    const info = PROVIDERS.find((p) => p.name === provider);
    set({
      provider,
      model: info?.models[0] ?? "",
    });
  },
  setModel: (model) => set({ model }),
  setApiKeyMasked: (apiKeyMasked) => set({ apiKeyMasked }),
  setDefaultLevel: (defaultLevel) => set({ defaultLevel }),
  setDefaultChapterRegex: (defaultChapterRegex) => set({ defaultChapterRegex }),
  setTokenBudget: (tokenBudget) => set({ tokenBudget }),
  loadFromBackend: async () => {
    try {
      const { getAllConfigMasked } = await import("../api/commands.js");
      const allConfig = await getAllConfigMasked();
      // Find which provider has a saved key
      const savedProvider = (["deepseek", "anthropic", "qwen", "kimi"] as ProviderName[]).find(
        (p) => allConfig[`apiKey:${p}`] && !allConfig[`apiKey:${p}`].includes("解密失败")
      );
      if (savedProvider) {
        const info = PROVIDERS.find((p) => p.name === savedProvider);
        set({
          provider: savedProvider,
          model: info?.models[0] ?? "",
          apiKeyMasked: allConfig[`apiKey:${savedProvider}`] ?? "",
          loaded: true,
        });
      } else {
        set({ loaded: true });
      }
      // Also load other persisted settings
      if (allConfig["defaultLevel"]) {
        set({ defaultLevel: allConfig["defaultLevel"] as RewriteLevel });
      }
    } catch {
      set({ loaded: true });
    }
  },
}));
