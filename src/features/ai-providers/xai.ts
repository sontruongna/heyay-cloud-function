import { createXai } from "@ai-sdk/xai";
import type { GeneratedLanguageModel } from "./types";

export function createXaiLanguageModel(
  modelName: string,
): GeneratedLanguageModel {
  return {
    model: createXai({ apiKey: process.env.XAI_API_KEY })(modelName),
    tools: {},
    providerOptions: {},
  };
}
