import { logger } from "firebase-functions";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createMistral } from "@ai-sdk/mistral";
import { createDeepSeek } from "@ai-sdk/deepseek";
import { createXai } from "@ai-sdk/xai";
import { LanguageModel, generateText, smoothStream, streamText } from "ai";
import { onRequest } from "firebase-functions/v2/https";
import { GoogleSafetySettings } from "../constants";
import { isPost, validateHttpRequest } from "../shared/http";

export const streamGenerateContent = onRequest(
  {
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

      const generated = createLanguageModel(provider, model, webSearch);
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
        for await (const textPart of streamText({
          ...input,
          experimental_transform: smoothStream({ delayInMs: null }),
        }).textStream) {
          response.write(
            `data: ${JSON.stringify({ text: textPart, stoped: false })}\n\n`,
          );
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
    }
  },
);

function createLanguageModel(
  provider: string,
  modelName: string,
  webSearch: boolean,
) {
  let model: LanguageModel;
  let tools: Record<string, unknown> = {};
  let providerOptions: Record<string, unknown> = {};
  switch (provider) {
    case "google": {
      const create = createGoogleGenerativeAI({
        apiKey: process.env.GOOGLE_GEMINI_API_KEY,
      });
      model = create(modelName);
      providerOptions = {
        google: { safetySettings: GoogleSafetySettings },
      };
      if (webSearch) {
        tools = { google_search: create.tools.googleSearch({}) };
      }
      break;
    }
    case "openai": {
      const create = createOpenAI({ apiKey: process.env.OPENAI_API_KEY });
      model = create.responses(modelName);
      if (webSearch) {
        tools = { web_search: create.tools.webSearch() };
      }
      break;
    }
    case "anthropic": {
      const create = createAnthropic({
        apiKey: process.env.ANTHROPIC_API_KEY,
      });
      model = create(modelName);
      if (webSearch) {
        tools = { web_search: create.tools.webSearch_20250305() };
      }
      break;
    }
    case "mistral":
      model = createMistral({ apiKey: process.env.MISTRAL_API_KEY })(modelName);
      providerOptions = { mistral: { safePrompt: false } };
      break;
    case "deepseek":
      model = createDeepSeek({ apiKey: process.env.DEEPSEEK_API_KEY })(modelName);
      break;
    case "xai":
      model = createXai({ apiKey: process.env.XAI_API_KEY })(modelName);
      break;
    default:
      throw new Error(`Unsupported provider: ${provider}`);
  }
  return { model, tools, providerOptions };
}
