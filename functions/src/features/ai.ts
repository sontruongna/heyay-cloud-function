import { logger } from "firebase-functions";
import { generateText, smoothStream, streamText } from "ai";
import { onRequest } from "firebase-functions/v2/https";
import { isPost, validateHttpRequest } from "../shared/http";
import type { GeneratedLanguageModel } from "./ai-providers/types";

export const streamGenerateContent = onRequest(
  {
    region: "asia-east1",
    minInstances: 1,
    secrets: [
      "GOOGLE_GEMINI_API_KEY",
      "OPENAI_API_KEY",
      "ANTHROPIC_API_KEY",
      "MISTRAL_API_KEY",
      "DEEPSEEK_API_KEY",
      "XAI_API_KEY",
    ],
    timeoutSeconds: 2 * 60,
  },
  async (request, response) => {
    try {
      const appCheck = await validateHttpRequest(request);
      if (appCheck !== true) {
        response
          .status(appCheck === "missing" ? 401 : 403)
          .send(
            appCheck === "missing"
              ? "Missing App Check token."
              : "Invalid App Check token.",
          );
        return;
      }

      if (!isPost(request)) {
        response.status(405).send("Only POST allowed");
        return;
      }

      const { provider, model, messages, config, stream, webSearch, prompt } =
        request.body;
      if (!provider || !model || (!messages && !prompt)) {
        response
          .status(400)
          .send(
            "Dữ liệu request không hợp lệ. Cần có trường messages|prompt, model, provider.",
          );
        return;
      }

      const generated = await createLanguageModel(provider, model, webSearch);
      const input = {
        model: generated.model,
        messages,
        prompt,
        tools: generated.tools,
        providerOptions: generated.providerOptions,
        ...(config ?? {}),
      } as any;
      if (stream) {
        response.setHeader("Content-Type", "text/event-stream");
        response.setHeader("Cache-Control", "no-cache");
        response.setHeader("Connection", "keep-alive");
        for await (const part of streamText({
          ...input,
          experimental_transform: smoothStream({ delayInMs: null }),
        }).fullStream) {
          if (part.type === "error") {
            throw part.error;
          }
          if (part.type === "text-delta") {
            response.write(
              `data: ${JSON.stringify({ text: part.text, stoped: false })}\n\n`,
            );
          }
        }
        response.write(`data: ${JSON.stringify({ text: "", stoped: true })}`);
        response.end();
        return;
      }

      const result = await generateText(input);
      if (result.text) {
        response.status(200).json({ text: result.text });
      } else {
        response.status(500).send("Lỗi không xác định");
      }
    } catch (error) {
      logger.error("Lỗi không xác định:", error);
      const message = "Không thể tạo nội dung.";
      if (response.headersSent) {
        const event = { text: "", stoped: true, error: message };
        response.end(`data: ${JSON.stringify(event)}\n\n`);
        return;
      }
      response.status(500).type("json").json({ error: message });
    }
  },
);

async function createLanguageModel(
  provider: string,
  modelName: string,
  webSearch: boolean,
): Promise<GeneratedLanguageModel> {
  switch (provider) {
    case "google": {
      const { createGoogleLanguageModel } =
        await import("./ai-providers/google.js");
      return createGoogleLanguageModel(modelName, webSearch);
    }
    case "openai": {
      const { createOpenAILanguageModel } =
        await import("./ai-providers/openai.js");
      return createOpenAILanguageModel(modelName, webSearch);
    }
    case "anthropic": {
      const { createAnthropicLanguageModel } =
        await import("./ai-providers/anthropic.js");
      return createAnthropicLanguageModel(modelName, webSearch);
    }
    case "mistral": {
      const { createMistralLanguageModel } =
        await import("./ai-providers/mistral.js");
      return createMistralLanguageModel(modelName);
    }
    case "deepseek": {
      const { createDeepSeekLanguageModel } =
        await import("./ai-providers/deepseek.js");
      return createDeepSeekLanguageModel(modelName);
    }
    case "xai": {
      const { createXaiLanguageModel } = await import("./ai-providers/xai.js");
      return createXaiLanguageModel(modelName);
    }
    default:
      throw new Error(`Unsupported provider: ${provider}`);
  }
}
