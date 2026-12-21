import functions = require("firebase-functions");
import { onCall, onRequest } from "firebase-functions/v2/https";
import OpenAI, { toFile } from "openai";
import axios from "axios";
import { GoogleGenAI } from "@google/genai";
import { removeUndefinedFields } from "../utils";
import { isPost, validateHttpRequest } from "../shared/http";

const imageSecrets = [
  "GOOGLE_GEMINI_API_KEY",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "MISTRAL_API_KEY",
  "STABILITY_API_KEY",
];
const imageOptions = {
  region: "asia-east1" as const,
  secrets: imageSecrets,
  timeoutSeconds: 5 * 60,
  memory: "1GiB" as const,
};

export const generateImage = onRequest(
  imageOptions,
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
      response.status(200).json(await generateImageResult(request.body, false));
    } catch (error) {
      if (error instanceof functions.https.HttpsError) throw error;
      console.error("Lỗi không xác định:", error);
      throw new functions.https.HttpsError(
        "internal",
        "Đã xảy ra lỗi phía server. Vui lòng thử lại sau.",
      );
    }
  },
);

export const generateImageV2 = onCall(
  { ...imageOptions, enforceAppCheck: true },
  async (request) => {
    try {
      return await generateImageResult(request.data, true);
    } catch (error) {
      if (error instanceof functions.https.HttpsError) throw error;
      console.error("Lỗi không xác định:", (error as any).data);
      throw new functions.https.HttpsError(
        "internal",
        "Đã xảy ra lỗi phía server. Vui lòng thử lại sau.",
      );
    }
  },
);

async function generateImageResult(data: any, callable: boolean): Promise<any> {
  const { provider, model, prompt, config, inputImages, previous_response_id } =
    data;
  if (!provider || !prompt)
    throw new functions.https.HttpsError(
      "internal",
      "Dữ liệu không hộp lệ. cần có provider, prompt",
    );
  if (provider === "google") {
    requireModel(model);
    const contents: any[] = [
      { text: prompt },
      ...(inputImages ?? []).map((image: string) => ({
        inlineData: { mimeType: "image/png", data: image },
      })),
    ];
    const result = await new GoogleGenAI({
      apiKey: process.env.GOOGLE_GEMINI_API_KEY,
    }).models.generateContent({
      model,
      contents,
      config: config?.aspectRatio
        ? { imageConfig: { aspectRatio: config.aspectRatio } }
        : {},
    });
    let base64 = "";
    for (const part of result.candidates?.[0]?.content?.parts ?? [])
      if (part.inlineData?.data) base64 = part.inlineData.data;
    return [{ base64 }];
  }
  if (provider === "openai") {
    requireModel(model);
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    if (!inputImages?.length && !callable) {
      const body: any = {
        model,
        prompt,
        n: 1,
        size: config?.size ?? "1024x1024",
        style: config?.style,
      };
      if (model === "dall-e-3") body.response_format = "b64_json";
      const result = await client.images.generate(body);
      return [{ base64: result.data?.[0]?.b64_json }];
    }
    if (callable && model === "dall-e-3" && config?.style) {
      const result = await client.images.generate({
        model,
        prompt,
        n: 1,
        size: "1024x1024",
        response_format: "b64_json",
        style: config.style,
      });
      return [{ base64: result.data?.[0]?.b64_json }];
    }
    if (callable && model === "gpt-image-1") {
      const content: any[] = [
        { type: "input_text", text: prompt },
        ...(inputImages ?? []).map((image: string) => ({
          type: "input_image",
          image_url: `data:image/jpeg;base64,${image}`,
        })),
      ];
      const result = await client.responses.create({
        model: "gpt-5-nano",
        previous_response_id,
        input: [{ role: "user", content }],
        tools: [{ type: "image_generation" }],
      });
      const image = result.output.filter(
        (item) => item.type === "image_generation_call",
      )[0] as any;
      return [{ base64: image.result, previous_response_id: result.id }];
    }
    const images = await Promise.all(
      inputImages.map(async (base64: string, index: number) =>
        toFile(Buffer.from(base64, "base64"), `image-${index}.png`, {
          type: "image/png",
        }),
      ),
    );
    const result = await client.images.edit({
      model: "gpt-image-1",
      image: images,
      prompt,
    });
    return [{ base64: result.data?.[0].b64_json }];
  }
  if (provider === "stability") return generateStabilityImage(data);
  throw new functions.https.HttpsError("internal", "Lỗi không xác định");
}

function requireModel(model?: string): asserts model is string {
  if (!model)
    throw new functions.https.HttpsError(
      "internal",
      "Dữ liệu không hộp lệ. cần có model",
    );
}

async function generateStabilityImage(data: any) {
  const { model, prompt, config } = data;
  if (!data.sd_version)
    throw new functions.https.HttpsError(
      "internal",
      "Dữ liệu không hộp lệ. cần có sd_version: sdxl/core/sd3",
    );
  const apiKey = process.env.STABILITY_API_KEY;
  if (data.sd_version === "sdxl") {
    requireModel(model);
    const text_prompts = [
      { text: prompt, weight: 1 },
      ...(data.negative_prompt
        ? [{ text: data.negative_prompt, weight: -1 }]
        : []),
    ];
    const body = removeUndefinedFields({
      text_prompts,
      cfg_scale: config?.cfg_scale,
      height: 1024,
      width: 1024,
      samples: 1,
      steps: config?.steps,
      seed: config?.seed,
      clip_guidance_preset: config?.clip_guidance_preset,
      style_preset: config?.style_preset,
      sampler: config?.sampler,
    });
    const result = await axios.post(
      `https://api.stability.ai/v1/generation/${model}/text-to-image`,
      body,
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
      },
    );
    return [{ base64: result.data?.artifacts[0]?.base64 }];
  }
  const formData = removeUndefinedFields({
    prompt,
    output_format: "jpeg",
    style_preset: config?.style_preset,
    seed: config?.seed,
    negative_prompt: data.negative_prompt,
  }) as any;
  if (data.sd_version === "sd3" && model) formData.model = model;
  const body = new FormData();
  for (const key in formData)
    if (formData[key]) body.append(key, formData[key]);
  const result = await axios.postForm(
    `https://api.stability.ai/v2beta/stable-image/generate/${data.sd_version}`,
    body,
    {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
    },
  );
  return [{ base64: result.data?.image }];
}
