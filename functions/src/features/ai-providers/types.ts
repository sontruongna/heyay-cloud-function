import type { LanguageModel } from "ai";

export type GeneratedLanguageModel = {
  model: LanguageModel;
  tools: Record<string, unknown>;
  providerOptions: Record<string, unknown>;
};
