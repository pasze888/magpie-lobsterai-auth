import test from "node:test";
import assert from "node:assert/strict";

import { sse } from "../lib/sse.mjs";
import { mergeChunks } from "../lib/assemble.mjs";
import { errorFrame, statusFor, StreamError } from "../lib/stream-error.mjs";
import { _requestInternals } from "../lib/request.mjs";

const enc = new TextEncoder();

function from(chunks) {
  return (async function* () {
    for (const c of chunks) yield enc.encode(c);
  })();
}

function sseResponse(text, { status = 200 } = {}) {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(enc.encode(text));
      controller.close();
    },
  });
  return new Response(body, { status, headers: { "content-type": "text/event-stream" } });
}

test("sse splits events across chunk boundaries", async () => {
  const got = [];
  for await (const rec of sse(from(['data: {"a"', ':1}\n\n', "data: [DONE]\n\n"]))) got.push(rec);
  assert.deepEqual(got, [
    { event: "", data: '{"a":1}' },
    { event: "", data: "[DONE]" },
  ]);
});

test("sse carries event names, joins multi-line data, ignores comments", async () => {
  const got = [];
  for await (const rec of sse(from([": keep-alive\n\nevent: error\ndata: {\"x\":\ndata: 1}\n\n"]))) got.push(rec);
  assert.deepEqual(got, [{ event: "error", data: '{"x":\n1}' }]);
});

test("statusFor maps LobsterAI business codes", () => {
  assert.equal(statusFor(40100, ""), 401);
  assert.equal(statusFor(40300, ""), 403);
  assert.equal(statusFor(42900, ""), 429);
  assert.equal(statusFor(0, "rate limit exceeded"), 429);
  assert.equal(statusFor(50000, ""), 400);
});

test("errorFrame recognises both error shapes and ignores normal chunks", () => {
  assert.equal(errorFrame({ event: "error", data: "boom" }).message, "boom");
  assert.equal(errorFrame({ event: "", data: JSON.stringify({ error: { code: 7, message: "x" } }) }).code, 7);
  assert.equal(errorFrame({ event: "", data: JSON.stringify({ choices: [{ delta: {} }] }) }), null);
  assert.equal(errorFrame({ event: "", data: "[DONE]" }), null);
});

test("mergeChunks reassembles a non-stream chat.completion", async () => {
  const recs = [
    { event: "", data: JSON.stringify({ choices: [{ delta: { role: "assistant" } }] }) },
    { event: "", data: JSON.stringify({ choices: [{ delta: { content: "he" } }] }) },
    { event: "", data: JSON.stringify({ choices: [{ delta: { content: "llo" } }] }) },
    { event: "", data: "[DONE]" },
  ];
  const out = await mergeChunks(
    (async function* () {
      for (const r of recs) yield r;
    })(),
    "m",
  );
  assert.equal(out.object, "chat.completion");
  assert.equal(out.choices[0].message.content, "hello");
});

test("mergeChunks throws StreamError on an error frame", async () => {
  await assert.rejects(
    () =>
      mergeChunks(
        (async function* () {
          yield { event: "error", data: JSON.stringify({ code: 40100, message: "expired" }) };
        })(),
        "m",
      ),
    (e) => e instanceof StreamError && e.payload.code === 40100,
  );
});

test("adaptChatResponse reassembles non-stream SSE into JSON", async () => {
  const resp = sseResponse(
    'data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n',
  );
  const out = await _requestInternals.adaptChatResponse(resp, JSON.stringify({ stream: false, model: "m" }));
  assert.equal(out.headers.get("content-type"), "application/json");
  assert.equal(out.headers.get("X-Magpie-Sign-In"), "kept");
  const body = await out.json();
  assert.equal(body.choices[0].message.content, "hi");
});

test("adaptChatResponse turns a 200 SSE error frame into a real status", async () => {
  const resp = sseResponse(
    'event: error\ndata: {"code":40100,"message":"expired"}\n\n',
  );
  const out = await _requestInternals.adaptChatResponse(resp, JSON.stringify({ stream: false, model: "m" }));
  assert.equal(out.status, 401);
  assert.equal(out.headers.get("X-Magpie-Sign-In"), "expired");
  const body = await out.json();
  assert.equal(body.error.code, 40100);
});

test("adaptChatResponse passes a stream through as SSE", async () => {
  const resp = sseResponse(
    'data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n',
  );
  const out = await _requestInternals.adaptChatResponse(resp, JSON.stringify({ stream: true, model: "m" }));
  assert.match(out.headers.get("content-type"), /event-stream/);
  const text = await out.text();
  assert.match(text, /"content":"hi"/);
  assert.match(text, /\[DONE\]/);
});

test("adaptChatResponse marks a real 401 expired", async () => {
  const out = await _requestInternals.adaptChatResponse(
    new Response("nope", { status: 401 }),
    JSON.stringify({ model: "m" }),
  );
  assert.equal(out.status, 401);
  assert.equal(out.headers.get("X-Magpie-Sign-In"), "expired");
});

test("the expired-token business code 40101 maps to 401", async () => {
  assert.equal(statusFor(40101, ""), 401);
  const resp = sseResponse('event: error\ndata: {"code":40101,"message":"expired"}\n\n');
  const out = await _requestInternals.adaptChatResponse(
    resp,
    JSON.stringify({ stream: false, model: "m" }),
  );
  assert.equal(out.status, 401);
  assert.equal(out.headers.get("X-Magpie-Sign-In"), "expired");
});
