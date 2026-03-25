/**
 * Unified API provider adapter.
 * Anthropic uses native format; DeepSeek/Qwen/Kimi use OpenAI-compatible format.
 */

import type {
  ProviderName,
  CompletionRequest,
  CompletionResponse,
  ApiError,
} from "./types.js";
import { PROVIDERS } from "./types.js";

const HTTP_TIMEOUT = 180_000; // 180s per PRD §7.1

export class ApiCallError extends Error {
  constructor(
    public readonly status: number,
    public readonly apiError: ApiError
  ) {
    super(`API error (${status}): ${apiError.message}`);
    this.name = "ApiCallError";
  }
}

/**
 * Build the Anthropic-format request body.
 */
function buildAnthropicBody(req: CompletionRequest) {
  const messages: Array<{
    role: string;
    content: string | Array<{ type: string; text: string; cache_control?: { type: string } }>;
  }> = [];

  // Build system content blocks
  const systemBlocks: Array<{
    type: string;
    text: string;
    cache_control?: { type: string };
  }> = [];

  if (req.system) {
    systemBlocks.push({
      type: "text",
      text: req.system,
      ...(req.cacheControl ? { cache_control: { type: "ephemeral" } } : {}),
    });
  }

  // User message with the chapter content
  for (const msg of req.messages) {
    if (msg.role === "system") continue; // handled via system parameter
    messages.push({ role: msg.role, content: msg.content });
  }

  // Assistant prefill
  if (req.assistantPrefill) {
    messages.push({ role: "assistant", content: req.assistantPrefill });
  }

  return {
    model: req.model,
    max_tokens: req.maxTokens,
    ...(systemBlocks.length > 0 ? { system: systemBlocks } : {}),
    messages,
  };
}

/**
 * Build the OpenAI-compatible request body.
 */
function buildOpenAIBody(req: CompletionRequest) {
  const messages: Array<{ role: string; content: string }> = [];

  // System message
  if (req.system) {
    messages.push({ role: "system", content: req.system });
  }

  for (const msg of req.messages) {
    if (msg.role === "system") {
      messages.push({ role: "system", content: msg.content });
    } else {
      messages.push({ role: msg.role, content: msg.content });
    }
  }

  // Assistant prefill
  if (req.assistantPrefill) {
    messages.push({ role: "assistant", content: req.assistantPrefill });
  }

  return {
    model: req.model,
    max_tokens: req.maxTokens,
    messages,
  };
}

/**
 * Parse Anthropic response format.
 */
function parseAnthropicResponse(data: any): CompletionResponse {
  const content =
    data.content
      ?.map((block: any) => block.text ?? "")
      .join("") ?? "";
  return {
    content,
    stopReason: data.stop_reason ?? null,
    promptTokens: data.usage?.input_tokens ?? 0,
    completionTokens: data.usage?.output_tokens ?? 0,
    model: data.model ?? "",
  };
}

/**
 * Parse OpenAI-compatible response format.
 */
function parseOpenAIResponse(data: any): CompletionResponse {
  const choice = data.choices?.[0];
  return {
    content: choice?.message?.content ?? "",
    stopReason: choice?.finish_reason ?? null,
    promptTokens: data.usage?.prompt_tokens ?? 0,
    completionTokens: data.usage?.completion_tokens ?? 0,
    model: data.model ?? "",
  };
}

/**
 * Make an API call to the specified provider.
 */
export async function callProvider(
  providerName: ProviderName,
  apiKey: string,
  request: CompletionRequest,
  customFetch?: typeof fetch
): Promise<CompletionResponse> {
  const provider = PROVIDERS[providerName];
  if (!provider) {
    throw new Error(`Unknown provider: ${providerName}`);
  }

  const isAnthropic = provider.useAnthropicFormat;
  const body = isAnthropic
    ? buildAnthropicBody(request)
    : buildOpenAIBody(request);

  const url = isAnthropic
    ? `${provider.baseUrl}/v1/messages`
    : `${provider.baseUrl}/chat/completions`;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (isAnthropic) {
    headers["x-api-key"] = apiKey;
    headers["anthropic-version"] = "2023-06-01";
  } else {
    headers["Authorization"] = `Bearer ${apiKey}`;
  }

  const fetchFn = customFetch ?? globalThis.fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HTTP_TIMEOUT);

  try {
    const response = await fetchFn(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    clearTimeout(timer);

    if (!response.ok) {
      let errorBody: any = {};
      try {
        errorBody = await response.json();
      } catch {
        // ignore parse error
      }

      const apiError: ApiError = {
        status: response.status,
        message:
          errorBody?.error?.message ??
          errorBody?.message ??
          `HTTP ${response.status}`,
        type: errorBody?.error?.type ?? undefined,
        raw: errorBody,
      };

      throw new ApiCallError(response.status, apiError);
    }

    const data = await response.json();
    return isAnthropic
      ? parseAnthropicResponse(data)
      : parseOpenAIResponse(data);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Normalize stop_reason across providers.
 * Anthropic: "end_turn", "max_tokens", "stop_sequence"
 * OpenAI: "stop", "length", "content_filter"
 */
export function normalizeStopReason(
  providerName: ProviderName,
  stopReason: string | null
): string | null {
  if (!stopReason) return null;

  const provider = PROVIDERS[providerName];
  if (provider.useAnthropicFormat) {
    // Already in Anthropic format
    return stopReason;
  }

  // OpenAI format → normalized
  switch (stopReason) {
    case "stop":
      return "end_turn";
    case "length":
      return "max_tokens";
    case "content_filter":
      return "content_filter";
    default:
      return stopReason;
  }
}
