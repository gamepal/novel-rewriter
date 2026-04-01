/**
 * Provider configuration and response types.
 */

export type ProviderName = "deepseek" | "qwen" | "kimi";

export interface ProviderConfig {
  name: ProviderName;
  displayName: string;
  baseUrl: string;
  models: string[];
}

export const PROVIDERS: Record<ProviderName, ProviderConfig> = {
  deepseek: {
    name: "deepseek",
    displayName: "深度求索 (DeepSeek)",
    baseUrl: "https://api.deepseek.com",
    models: ["deepseek-chat", "deepseek-reasoner"],
  },
  qwen: {
    name: "qwen",
    displayName: "阿里云 (通义千问)",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    models: ["qwen-max", "qwen2.5-72b-instruct", "qwen-plus"],
  },
  kimi: {
    name: "kimi",
    displayName: "月之暗面 (Kimi)",
    baseUrl: "https://api.moonshot.ai/v1",
    models: ["kimi-k2.5", "moonshot-v1-32k", "moonshot-v1-128k"],
  },
};

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface CompletionRequest {
  model: string;
  messages: ChatMessage[];
  maxTokens: number;
  /** System message (sent as system role in OpenAI-compatible format) */
  system?: string;
  /** Assistant prefill (partial assistant message to guide output) */
  assistantPrefill?: string;
}

export interface CompletionResponse {
  content: string;
  stopReason: string | null;
  promptTokens: number;
  completionTokens: number;
  model: string;
}

export interface ApiError {
  status: number;
  message: string;
  type?: string;
  raw?: unknown;
}
