import { createDeepSeek } from "@ai-sdk/deepseek";
import type { GeneratedLanguageModel } from "./types";

export function createDeepSeekLanguageModel(
  modelName: string,
): GeneratedLanguageModel {
  return {
    model: createDeepSeek({ apiKey: process.env.DEEPSEEK_API_KEY })(modelName),
    tools: {},
    providerOptions: {},
  };
}
