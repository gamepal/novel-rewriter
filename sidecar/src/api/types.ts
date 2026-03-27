/**
 * Provider configuration and response types.
 */

export type ProviderName = "anthropic" | "deepseek" | "qwen" | "kimi";

export interface ProviderConfig {
  name: ProviderName;
  displayName: string;
  baseUrl: string;
  models: string[];
  /** Whether to use Anthropic's native API format (vs OpenAI-compatible) */
  useAnthropicFormat: boolean;
}

export const PROVIDERS: Record<ProviderName, ProviderConfig> = {
  anthropic: {
    name: "anthropic",
    displayName: "Anthropic (Claude)",
    baseUrl: "https://api.anthropic.com",
    models: [
      "claude-sonnet-4-5-20250514",
      "claude-opus-4-5-20250409",
      "claude-sonnet-4-20250514",
    ],
    useAnthropicFormat: true,
  },
  deepseek: {
    name: "deepseek",
    displayName: "深度求索 (DeepSeek)",
    baseUrl: "https://api.deepseek.com",
    models: ["deepseek-chat", "deepseek-reasoner"],
    useAnthropicFormat: false,
  },
  qwen: {
    name: "qwen",
    displayName: "阿里云 (通义千问)",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    models: ["qwen-max", "qwen2.5-72b-instruct", "qwen-plus"],
    useAnthropicFormat: false,
  },
  kimi: {
    name: "kimi",
    displayName: "月之暗面 (Kimi)",
    baseUrl: "https://api.moonshot.ai/v1",
    models: ["kimi-k2.5", "moonshot-v1-32k", "moonshot-v1-128k"],
    useAnthropicFormat: false,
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
  /** System message (used separately for Anthropic format) */
  system?: string;
  /** Anthropic-specific: assistant prefill */
  assistantPrefill?: string;
  /** Anthropic-specific: cache control for system/synopsis blocks */
  cacheControl?: boolean;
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
