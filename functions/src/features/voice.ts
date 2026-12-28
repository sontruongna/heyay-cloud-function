import { randomUUID } from "node:crypto";
import { logger } from "firebase-functions";
import { defineSecret } from "firebase-functions/params";
import { onRequest } from "firebase-functions/v2/https";
import { isPost, verifyAppCheckToken } from "../shared/http";

const openaiApiKey = defineSecret("OPENAI_API_KEY");
const geminiApiKey = defineSecret("GOOGLE_GEMINI_API_KEY");

const openaiCallsUrl = "https://api.openai.com/v1/realtime/calls";
const geminiInteractionsUrl =
  "https://generativelanguage.googleapis.com/v1beta/interactions";
const upstreamTimeoutMs = 15_000;

const openaiSession = {
  type: "realtime",
  model: "gpt-realtime-2.1",
  instructions: [
    "Reply in the language of the user's latest question unless they request another language.",
    "If the question is unclear, ask the user to repeat it instead of guessing.",
  ].join(" "),
  output_modalities: ["audio"],
  audio: {
    input: {
      transcription: { model: "gpt-transcribe" },
      turn_detection: { type: "server_vad", create_response: true },
    },
    output: { voice: "marin" },
  },
};

type VoiceProvider = "openai" | "google";
type VoiceSession = { sessionId: string; sdpAnswer: string };

const errors = {
  METHOD_NOT_ALLOWED: [405, "Only POST allowed"],
  APP_CHECK_FAILED: [401, "App Check verification failed"],
  INVALID_REQUEST: [400, "Expected provider (openai or google) and sdpOffer"],
  UPSTREAM_ERROR: [502, "Could not start voice session"],
  UPSTREAM_TIMEOUT: [504, "Voice session provider timed out"],
} as const;

class VoiceUpstreamError extends Error {
  constructor(readonly status: number) {
    super("Voice upstream rejected the request");
  }
}

export const createVoiceSession = onRequest(
  {
    region: "asia-east1",
    secrets: [openaiApiKey, geminiApiKey],
    timeoutSeconds: 30,
  },
  async (request, response) => {
    const startedAt = Date.now();
    let provider: VoiceProvider | undefined;

    function sendError(code: keyof typeof errors, upstreamStatus?: number) {
      const [status, message] = errors[code];
      logger.warn("Voice session failed", {
        provider: provider ?? null,
        code,
        durationMs: Date.now() - startedAt,
        ...(upstreamStatus !== undefined && { upstreamStatus }),
      });
      response.status(status).json({ error: { code, message } });
    }

    response.setHeader("Cache-Control", "no-store");
    if (!isPost(request)) {
      response.setHeader("Allow", "POST");
      sendError("METHOD_NOT_ALLOWED");
      return;
    }

    const requestedProvider: unknown = request.body?.provider;
    if (requestedProvider === "openai" || requestedProvider === "google") {
      provider = requestedProvider;
    }

    const appCheck = await verifyAppCheckToken(
      request.header("X-Firebase-AppCheck"),
    );
    if (appCheck !== true) {
      sendError("APP_CHECK_FAILED");
      return;
    }

    const sdpOffer: unknown = request.body?.sdpOffer;
    if (!request.is("application/json") || !provider || !isNonBlank(sdpOffer)) {
      sendError("INVALID_REQUEST");
      return;
    }

    // Both Gemini requests and their response bodies share one deadline.
    const signal = AbortSignal.timeout(upstreamTimeoutMs);
    try {
      const session =
        provider === "openai"
          ? await createOpenAICall(sdpOffer, signal)
          : await createGeminiInteraction(sdpOffer, signal);
      logger.info("Voice session created", {
        provider,
        durationMs: Date.now() - startedAt,
      });
      response.status(200).json(session);
    } catch (error) {
      if (signal.aborted) {
        sendError("UPSTREAM_TIMEOUT");
        return;
      }
      sendError(
        "UPSTREAM_ERROR",
        error instanceof VoiceUpstreamError ? error.status : undefined,
      );
    }
  },
);

async function createOpenAICall(
  sdpOffer: string,
  signal: AbortSignal,
): Promise<VoiceSession> {
  // FormData string parts normalize line endings. Encode the two parts
  // explicitly so the SDP bytes are passed through unchanged.
  const boundary = randomUUID();
  const body = [
    `--${boundary}`,
    'Content-Disposition: form-data; name="sdp"',
    "Content-Type: application/sdp",
    "",
    sdpOffer,
    `--${boundary}`,
    'Content-Disposition: form-data; name="session"',
    "Content-Type: application/json",
    "",
    JSON.stringify(openaiSession),
    `--${boundary}--`,
    "",
  ].join("\r\n");

  const response = await postUpstream(
    openaiCallsUrl,
    {
      Authorization: `Bearer ${openaiApiKey.value()}`,
      "Content-Type": `multipart/form-data; boundary=${boundary}`,
    },
    body,
    signal,
  );
  const sdpAnswer = await response.text();
  const location = response.headers.get("Location");
  const sessionId = location
    ? /\/realtime\/calls\/([^/]+)$/.exec(
        new URL(location, openaiCallsUrl).pathname,
      )?.[1]
    : undefined;
  return readSession(sessionId, sdpAnswer);
}

async function createGeminiInteraction(
  sdpOffer: string,
  signal: AbortSignal,
): Promise<VoiceSession> {
  const headers = {
    "x-goog-api-key": geminiApiKey.value(),
    "Content-Type": "application/json",
  };
  const interaction = await postUpstream(
    geminiInteractionsUrl,
    headers,
    JSON.stringify({ model: "gemini-live-1", store: false }),
    signal,
  );
  const { id } = (await interaction.json()) as { id?: unknown };
  if (!isNonBlank(id)) {
    throw new Error("Missing Gemini interaction ID");
  }

  const negotiation = await postUpstream(
    `${geminiInteractionsUrl}/${encodeURIComponent(id)}:webrtc`,
    headers,
    JSON.stringify({ offer_sdp: sdpOffer }),
    signal,
  );
  const { answer_sdp } = (await negotiation.json()) as { answer_sdp?: unknown };
  return readSession(id, answer_sdp);
}

async function postUpstream(
  url: string,
  headers: HeadersInit,
  body: string,
  signal: AbortSignal,
): Promise<Response> {
  const response = await fetch(url, {
    method: "POST",
    headers,
    body,
    signal,
    redirect: "error",
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new VoiceUpstreamError(response.status);
  }
  return response;
}

function readSession(sessionId: unknown, sdpAnswer: unknown): VoiceSession {
  if (!isNonBlank(sessionId) || !isNonBlank(sdpAnswer)) {
    throw new Error("Incomplete voice session response");
  }
  return { sessionId, sdpAnswer };
}

function isNonBlank(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}
