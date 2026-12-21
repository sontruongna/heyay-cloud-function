import { createOpenAI } from "@ai-sdk/openai";
import type { GeneratedLanguageModel } from "./types";

export function createOpenAILanguageModel(
  modelName: string,
  webSearch: boolean,
): GeneratedLanguageModel {
  const create = createOpenAI({ apiKey: process.env.OPENAI_API_KEY });

  return {
    model: create.responses(modelName),
    tools: webSearch ? { web_search: create.tools.webSearch() } : {},
    providerOptions: {},
  };
}
