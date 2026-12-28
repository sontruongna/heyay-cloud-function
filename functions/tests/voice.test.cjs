const assert = require("node:assert/strict");
const { beforeEach, test } = require("node:test");
const admin = require("firebase-admin");
const { createVoiceSession } = require("../lib/index.js");

const offer = "v=0\r\ns=offer\na=sendrecv\r\n";
const answer = "v=0\r\ns=answer\r\n";
const geminiUrl =
  "https://generativelanguage.googleapis.com/v1beta/interactions";

process.env.OPENAI_API_KEY = "openai-test-key";
process.env.GOOGLE_GEMINI_API_KEY = "gemini-test-key";

beforeEach((t) => {
  t.mock.method(admin.appCheck(), "verifyToken", async (token) => {
    if (token !== "valid-app-check") throw new Error("Invalid token");
    return {};
  });
  t.mock.method(globalThis, "fetch", async () => {
    assert.fail("Unexpected upstream request");
  });
});

async function send(
  body,
  { method = "POST", token = "valid-app-check", json = true } = {},
) {
  const result = {};
  await createVoiceSession(
    {
      method,
      body,
      header: (name) => {
        assert.equal(name, "X-Firebase-AppCheck");
        return token;
      },
      is: (type) => json && type,
    },
    {
      setHeader(name, value) {
        result[name] = value;
      },
      status(status) {
        result.status = status;
        return this;
      },
      json(body) {
        result.body = body;
      },
    },
  );
  return result;
}

function assertError(result, status, code) {
  assert.equal(result.status, status);
  assert.equal(result.body.error.code, code);
  assert.equal(typeof result.body.error.message, "string");
  assert.equal(result["Cache-Control"], "no-store");
}

test("OpenAI sends both multipart parts without changing SDP", async () => {
  const fetch = globalThis.fetch;
  fetch.mock.mockImplementation(async (url, init) => {
    assert.equal(url, "https://api.openai.com/v1/realtime/calls");
    assert.equal(init.method, "POST");
    assert.equal(init.headers.Authorization, "Bearer openai-test-key");
    const form = await new Request(url, init).formData();
    assert.equal(form.get("sdp"), offer);
    const session = JSON.parse(form.get("session"));
    assert.equal(session.type, "realtime");
    assert.deepEqual(session.output_modalities, ["audio"]);
    assert.match(
      session.instructions,
      /language of the user's latest question/,
    );
    assert.deepEqual(session.audio.input.transcription, {
      model: "gpt-transcribe",
    });
    assert.equal(session.audio.input.turn_detection.type, "server_vad");
    assert.equal(session.audio.input.turn_detection.create_response, true);
    return new Response(answer, {
      status: 201,
      headers: { Location: "/v1/realtime/calls/rtc_test" },
    });
  });

  const result = await send({ provider: "openai", sdpOffer: offer });
  assert.deepEqual(result, {
    status: 200,
    "Cache-Control": "no-store",
    body: { sessionId: "rtc_test", sdpAnswer: answer },
  });
  assert.equal(fetch.mock.callCount(), 1);
});

test("Gemini creates an interaction before exchanging SDP", async () => {
  const fetch = globalThis.fetch;
  fetch.mock.mockImplementationOnce(async () => Response.json({ id: "abc/+" }));
  fetch.mock.mockImplementationOnce(
    async () => Response.json({ answer_sdp: answer }),
    1,
  );

  const result = await send({ provider: "google", sdpOffer: offer });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { sessionId: "abc/+", sdpAnswer: answer });
  assert.equal(fetch.mock.callCount(), 2);
  const [[createUrl, create], [exchangeUrl, exchange]] = fetch.mock.calls.map(
    ({ arguments: args }) => args,
  );
  assert.equal(createUrl, geminiUrl);
  assert.equal(exchangeUrl, `${geminiUrl}/abc%2F%2B:webrtc`);
  assert.deepEqual(JSON.parse(create.body), {
    model: "gemini-live-1",
    store: false,
  });
  assert.deepEqual(JSON.parse(exchange.body), { offer_sdp: offer });
  for (const request of [create, exchange]) {
    assert.equal(request.method, "POST");
    assert.equal(request.headers["x-goog-api-key"], "gemini-test-key");
    assert.equal(request.signal, create.signal);
  }
});

test("rejects wrong methods, missing/invalid App Check and invalid requests", async () => {
  const goodBody = { provider: "openai", sdpOffer: offer };
  const wrongMethod = await send(goodBody, { method: "GET" });
  assertError(wrongMethod, 405, "METHOD_NOT_ALLOWED");
  assert.equal(wrongMethod.Allow, "POST");
  for (const token of ["", "bad-token"]) {
    assertError(await send(goodBody, { token }), 401, "APP_CHECK_FAILED");
  }
  for (const body of [
    "{",
    { provider: "OpenAI", sdpOffer: offer },
    { provider: "openai" },
    { provider: "gemini", sdpOffer: offer },
    { provider: "google", sdpOffer: 123 },
    { provider: "openai", sdpOffer: " " },
  ]) {
    assertError(await send(body), 400, "INVALID_REQUEST");
  }
  assertError(await send(goodBody, { json: false }), 400, "INVALID_REQUEST");
  assert.equal(globalThis.fetch.mock.callCount(), 0);
});

test("maps refusal and incomplete provider responses to 502", async () => {
  const fetch = globalThis.fetch;
  const responses = [
    () => new Response("private upstream response", { status: 429 }),
    () => new Response(answer),
    () =>
      new Response("", {
        headers: { Location: "/v1/realtime/calls/rtc_test" },
      }),
    () => Response.json({}),
    () => Response.json({ id: "test" }),
    () => Response.json({ answer_sdp: 5 }),
  ];
  responses.forEach((response, index) => {
    fetch.mock.mockImplementationOnce(async () => response(), index);
  });
  for (const provider of ["openai", "openai", "openai", "google", "google"]) {
    const result = await send({ provider, sdpOffer: offer });
    assertError(result, 502, "UPSTREAM_ERROR");
    assert.equal(result.body.error.message, "Could not start voice session");
  }
  assert.equal(fetch.mock.callCount(), 6);
});

test("maps a timeout while reading the provider response to 504", async (t) => {
  const controller = new AbortController();
  const timeout = t.mock.method(
    AbortSignal,
    "timeout",
    () => controller.signal,
  );
  globalThis.fetch.mock.mockImplementation(async () => ({
    ok: true,
    async text() {
      controller.abort(new DOMException("Timed out", "TimeoutError"));
      throw controller.signal.reason;
    },
  }));
  assertError(
    await send({ provider: "openai", sdpOffer: offer }),
    504,
    "UPSTREAM_TIMEOUT",
  );
  assert.deepEqual(timeout.mock.calls[0].arguments, [15_000]);
});
