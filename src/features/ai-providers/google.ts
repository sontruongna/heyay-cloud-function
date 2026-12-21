import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { GoogleSafetySettings } from "../../constants";
import type { GeneratedLanguageModel } from "./types";

export function createGoogleLanguageModel(
  modelName: string,
  webSearch: boolean,
): GeneratedLanguageModel {
  const create = createGoogleGenerativeAI({
    apiKey: process.env.GOOGLE_GEMINI_API_KEY,
  });

  return {
    model: create(modelName),
    tools: webSearch ? { google_search: create.tools.googleSearch({}) } : {},
    providerOptions: {
      google: { safetySettings: GoogleSafetySettings },
    },
  };
}
