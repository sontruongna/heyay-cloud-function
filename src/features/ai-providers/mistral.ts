import { createMistral } from "@ai-sdk/mistral";
import type { GeneratedLanguageModel } from "./types";

export function createMistralLanguageModel(
  modelName: string,
): GeneratedLanguageModel {
  const model = createMistral({ apiKey: process.env.MISTRAL_API_KEY })(
    modelName,
  );

  return {
    model,
    tools: {},
    providerOptions: { mistral: { safePrompt: false } },
  };
}
