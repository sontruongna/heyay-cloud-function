import { createAnthropic } from "@ai-sdk/anthropic";
import type { GeneratedLanguageModel } from "./types";

export function createAnthropicLanguageModel(
  modelName: string,
  webSearch: boolean,
): GeneratedLanguageModel {
  const create = createAnthropic({
    apiKey: process.env.ANTHROPIC_API_KEY,
  });

  return {
    model: create(modelName),
    tools: webSearch ? { web_search: create.tools.webSearch_20250305() } : {},
    providerOptions: {},
  };
}
