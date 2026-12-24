import { onRequest } from "firebase-functions/v2/https";
import OpenAI from "openai";
import axios from "axios";
import { Readable } from "stream";
import { isPost, validateHttpRequest } from "../shared/http";

export const streamSpeech = onRequest(
  {
    region: "asia-east1",
    secrets: [
      "GOOGLE_GEMINI_API_KEY",
      "OPENAI_API_KEY",
      "ANTHROPIC_API_KEY",
      "MISTRAL_API_KEY",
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
      const {
        input,
        voice = "nova",
        model = "gpt-4o-mini-tts",
        instructions = "",
      } = request.body;
      const result = await axios.post(
        "https://api.openai.com/v1/audio/speech",
        { model, input, voice, instructions, response_format: "mp3" },
        {
          responseType: "arraybuffer",
          headers: {
            Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
            "Content-Type": "application/json",
          },
        },
      );
      response.setHeader("Content-Type", "audio/mpeg");
      response.send(Buffer.from(result.data));
    } catch {
      response.status(500).json({ error: "Streaming failed" });
    }
  },
);

export const streamSpeechV2 = onRequest(
  { region: "asia-east1", timeoutSeconds: 300, secrets: ["OPENAI_API_KEY"] },
  async (request, response) => {
    try {
      response.setHeader("Connection", "keep-alive");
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
      const {
        input,
        voice = "nova",
        model = "gpt-4o-mini-tts",
        instructions = "Speak in a warm, friendly and cheerful tone, like you are chatting with a close friend.",
      } = request.query as { [key: string]: string };
      const result = await new OpenAI({
        apiKey: process.env.OPENAI_API_KEY,
      }).audio.speech.create({
        model,
        voice,
        input,
        instructions,
        response_format: "opus",
      });
      response.setHeader("Content-Type", "audio/mpeg");
      const nodeStream = webStreamToNodeStream(result.body!);
      nodeStream.pipe(response);
      nodeStream.on("end", () => response.end());
    } catch {
      response.status(500).send("Streaming failed");
    }
  },
);

function webStreamToNodeStream(
  webStream: ReadableStream<Uint8Array>,
): Readable {
  const reader = webStream.getReader();
  return new Readable({
    async read() {
      try {
        const { done, value } = await reader.read();
        if (done) this.push(null);
        else this.push(Buffer.from(value));
      } catch (error) {
        this.destroy(error as Error);
      }
    },
  });
}
