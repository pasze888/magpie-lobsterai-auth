process.env.LOBSTERAI_INSTALLATION_UUID ||= "test-install-uuid";
import test from "node:test";
import assert from "node:assert/strict";

import {
  adaptRequestBody,
  applyKimiK3Contract,
  authorizedFetch,
  isKimiK3,
  requestHeaders,
  applyClientTrace,
  resolveThinkingLevel,
} from "../lib/request.mjs";
import { magpieModel, modelInfo, rememberServerModels } from "../lib/catalog.mjs";
import { emulationOs } from "../lib/constants.mjs";

test("desktop UA and client hints are consistent, never a Linux build", () => {
  const headers = requestHeaders("test-token");
  const ua = headers.get("user-agent") || "";
  const platform = headers.get("sec-ch-ua-platform") || "";
  assert.match(ua, /LobsterAI\//);
  assert.match(ua, /Chrome\//);
  assert.match(ua, /Electron\//);
  assert.match(ua, /(Windows NT|Macintosh)/);
  assert.match(headers.get("sec-ch-ua") || "", /"Chromium";v="144"/);
  assert.match(headers.get("sec-ch-ua") || "", /"Not_A Brand";v="8"/);
  assert.match(ua, /Chrome\/144\.0\.7559\.111 Electron\/40\.2\.1/);
  assert.equal(headers.get("sec-ch-ua-mobile"), "?0");
  // 官方无 Linux 版：平台只会是 Windows 或 macOS，且与 UA 一致
  assert.match(platform, /^"(Windows|macOS)"$/);
  if (platform === '"Windows"') assert.match(ua, /Windows NT/);
  else assert.match(ua, /Macintosh/);
  assert.equal(headers.get("accept-language"), "zh-CN");
});

test("2026.9.4 sends no trace context or x-lobster-* headers", () => {
  const headers = applyClientTrace(new Headers({ accept: "application/json" }));
  for (const name of ["traceparent", "x-lobster-turn-id", "x-lobster-user-message", "x-lobster-session-id"]) {
    assert.equal(headers.get(name), null, `${name} must not be sent`);
  }
  assert.equal(headers.get("sec-fetch-site"), "none");
  assert.equal(headers.get("priority"), "u=4, i");
});

test("the session id and user message ride in the body", () => {
  const out = JSON.parse(
    adaptRequestBody(
      JSON.stringify({
        model: "deepseek-flash",
        messages: [
          { role: "system", content: "sys" },
          { role: "user", content: "你好" },
        ],
      }),
      undefined,
      { id: "sess_1" },
    ),
  );
  assert.equal(out.session_id, "sess_1");
  assert.equal(out.user_message, "你好");
});

test("a turn without a session id omits session_id", () => {
  const out = JSON.parse(
    adaptRequestBody(JSON.stringify({ messages: [{ role: "user", content: "hi" }] }), undefined, {}),
  );
  assert.equal("session_id" in out, false);
  assert.equal(out.user_message, "hi");
});

test("keeps DeepSeek Harness text but strips resale signatures", () => {
  const input = {
    model: "deepseek-flash",
    messages: [
      {
        role: "system",
        content:
          "You are an AI agent powered by DeepSeek Harness. You are Claude Code, Anthropic's official CLI for Claude.",
      },
      { role: "user", content: "Tell me about DeepSeek Harness" },
      { role: "tool", content: "x-anthropic-billing-header: abc" },
    ],
    tools: [{ function: { name: "read", description: "Read for DeepSeek Harness" } }],
  };
  const output = JSON.parse(adaptRequestBody(JSON.stringify(input)));
  // DSH 名字保留（官方产品本身就是 DSH），只改强签名
  assert.equal(
    output.messages[0].content,
    "You are an AI agent powered by DeepSeek Harness. You are Claude Code, Anthropic's CLI for Claude.",
  );
  assert.equal(output.messages[1].content, input.messages[1].content);
  assert.equal(output.messages[2].content, "");
  assert.equal(output.tools[0].function.description, "Read for DeepSeek Harness");
});

test("rewords resale signatures in every message role", () => {
  const input = {
    model: "deepseek-flash",
    messages: [
      { role: "system", content: "You are Claude Code, Anthropic's official CLI for Claude." },
      { role: "user", content: "x-anthropic-billing-header: abc\nCodex CLI is an open source project led by OpenAI." },
      { role: "tool", content: "the Codex CLI is an open source project led by OpenAI." },
    ],
  };
  const output = JSON.parse(adaptRequestBody(JSON.stringify(input)));
  assert.equal(output.messages[0].content, "You are Claude Code, Anthropic's CLI for Claude.");
  assert.equal(output.messages[1].content, "The Codex CLI is an open source project led by OpenAI.");
  assert.equal(output.messages[2].content, input.messages[2].content);
});

const OPTIONS_MODEL = "test-options-model";
rememberServerModels([
  {
    modelId: OPTIONS_MODEL,
    modelName: "Options",
    supportsThinking: true,
    requestCapabilities: ["thinking-level-control-v1", "lobsterai-options-v1"],
    thinkingConfig: {
      options: [
        { level: "off", openclawLevel: "off" },
        { level: "high", openclawLevel: "high" },
        { level: "max", openclawLevel: "xhigh" },
      ],
      defaultLevel: "high",
    },
  },
]);

test("thinking effort is folded into lobsterai_options when the model opts in", () => {
  const text = JSON.stringify({
    model: OPTIONS_MODEL,
    reasoning_effort: "xhigh",
    messages: [{ role: "user", content: "hi" }],
  });
  const out = JSON.parse(adaptRequestBody(text, OPTIONS_MODEL));
  assert.deepEqual(out.lobsterai_options, {
    version: 1,
    thinking: { level: "max" },
  });
  assert.equal("reasoning_effort" in out, false);
});

test("lobsterai_options is replaced wholesale, never merged", () => {
  const out = JSON.parse(adaptRequestBody(JSON.stringify({
    model: OPTIONS_MODEL,
    reasoning_effort: "xhigh",
    reasoningEffort: "low",
    reasoning: { effort: "low", summary: "auto" },
    lobsterai_options: { extra: true, version: 7, thinking: { budget: 100 } },
  }), OPTIONS_MODEL));
  assert.equal("reasoning" in out, false);
  assert.equal(out.reasoningEffort, undefined);
  assert.deepEqual(out.lobsterai_options, { version: 1, thinking: { level: "max" } });
  assert.equal(applyKimiK3Contract({ reasoning: { effort: "low" } }).reasoning, undefined);
});

test("JSON bodies preserve options across binary and Request inputs", async () => {
  const url = "https://example.invalid/chat";
  const text = JSON.stringify({ model: OPTIONS_MODEL, reasoning_effort: "xhigh" });
  const bytes = new TextEncoder().encode(text);
  const headers = { "content-type": "application/json", "content-length": String(bytes.length) };
  const ctx = {
    getAuth: async () => ({ access: "test", expires: Date.now() + 3600000 }),
    fetchImpl: async (_, init) => {
      assert.equal(init.headers.get("content-length"), null);
      assert.equal(init.headers.get("content-type"), "application/json");
      return Response.json(JSON.parse(init.body));
    },
  };
  for (const body of [bytes.buffer, new DataView(bytes.buffer), new Blob([text], { type: "application/json" }), new Request(url, { method: "POST", headers, body: text })]) {
    const response = body instanceof Request
      ? await authorizedFetch(body, {}, ctx)
      : await authorizedFetch(url, { method: "POST", headers: body instanceof Blob ? {} : headers, body }, ctx);
    const result = await response.json();
    assert.equal(result.reasoning, undefined);
    assert.equal(result.lobsterai_options.thinking.level, "max");
  }
});

test("a consumed upload returns the original 401 without resending", async () => {
  let calls = 0;
  const body = new Response("upload").body;
  const response = await authorizedFetch("https://example.invalid/chat", { method: "POST", body }, {
    getAuth: async () => ({ access: "test", refresh: "test", expires: Date.now() + 3600000 }),
    fetchImpl: async (_, init) => {
      calls++;
      assert.equal(await new Response(init.body).text(), "upload");
      return new Response("denied", { status: 401 });
    },
  });
  assert.equal(calls, 1);
  assert.equal(response.status, 401);
  assert.equal(await response.text(), "denied");
});

test("a missing effort uses the model default", () => {
  const out = JSON.parse(
    adaptRequestBody(JSON.stringify({ model: OPTIONS_MODEL }), OPTIONS_MODEL),
  );
  assert.deepEqual(out.lobsterai_options.thinking, { level: "high" });
});

test("a model without lobsterai-options-v1 passes reasoning_effort through", () => {
  rememberServerModels([{
    modelId: "test-options-not-advertised",
    modelName: "Not advertised",
    supportsThinking: true,
    requestCapabilities: ["thinking-level-control-v1"],
    thinkingConfig: {
      options: [{ level: "high", openclawLevel: "high" }],
      defaultLevel: "high",
    },
  }]);
  const out = JSON.parse(adaptRequestBody(
    JSON.stringify({ model: "test-options-not-advertised", reasoning_effort: "high" }),
    "test-options-not-advertised",
  ));
  assert.equal("lobsterai_options" in out, false);
  assert.equal(out.reasoning_effort, "high");
});

test("a model unknown to the catalog never gets lobsterai_options", () => {
  const out = JSON.parse(adaptRequestBody(
    JSON.stringify({
      model: "not-in-the-catalog",
      reasoning_effort: "high",
      reasoningEffort: "low",
      reasoning: { effort: "low", summary: "auto" },
    }),
    "not-in-the-catalog",
  ));
  assert.equal("lobsterai_options" in out, false);
  assert.equal(out.reasoning_effort, "high");
  assert.equal("reasoningEffort" in out, false);
  assert.equal("reasoning" in out, false);
});

test("Kimi K3 sends its fixed contract", () => {
  const payload = {
    model: "kimi-k3",
    temperature: 0.7,
    top_p: 0.9,
    max_completion_tokens: 1234,
    stream_options: { include_usage: true },
    thinking: { type: "enabled" },
    messages: [
      {
        role: "assistant",
        tool_calls: [{ id: "call_1", type: "function", function: { name: "x", arguments: "{}" } }],
      },
    ],
  };
  applyKimiK3Contract(payload);
  assert.equal(payload.reasoning_effort, "max");
  assert.equal(payload.max_tokens, 1234);
  assert.equal("max_completion_tokens" in payload, false);
  assert.equal("temperature" in payload, false);
  assert.equal("top_p" in payload, false);
  assert.equal("stream_options" in payload, false);
  assert.equal("lobsterai_options" in payload, false);
  assert.equal(payload.messages[0].reasoning_content, "");
  assert.equal(isKimiK3("kimi-k3-YoudaoInner"), true);
  assert.equal(isKimiK3("Kimi-K3"), true);
});

test("Kimi K3 never sends lobsterai_options", () => {
  const out = JSON.parse(
    adaptRequestBody(
      JSON.stringify({ model: "kimi-k3", reasoning_effort: "max" }),
      "kimi-k3",
    ),
  );
  assert.equal("lobsterai_options" in out, false);
  assert.equal(out.reasoning_effort, "max");
});

test("thinking level resolution accepts server and OpenClaw spellings", () => {
  const thinking = modelInfo("deepseek-flash").thinking;
  assert.equal(resolveThinkingLevel(thinking, "xhigh"), "max");
  assert.equal(resolveThinkingLevel(thinking, "max"), "max");
  assert.equal(resolveThinkingLevel(thinking, "none"), "off");
  assert.equal(resolveThinkingLevel(thinking, undefined), "high");
});

test("enterprise accounts send LobsterAI context headers", () => {
  const headers = requestHeaders("access", undefined, {
    enterpriseId: "1001",
  });
  assert.equal(headers.get("X-LobsterAI-Account-Mode"), "enterprise");
  assert.equal(headers.get("X-LobsterAI-Enterprise-Id"), "1001");
  assert.equal(headers.get("Authorization"), "Bearer access");
});

test("Kimi family strips fixed sampling; only kimi-k3 forces max", () => {
  const k31 = JSON.parse(
    adaptRequestBody(
      JSON.stringify({
        model: "kimi-k3.1-pro",
        temperature: 0.7,
        top_p: 0.5,
        n: 2,
        presence_penalty: 0.1,
        frequency_penalty: 0.1,
        reasoning_effort: "high",
        messages: [
          {
            role: "assistant",
            tool_calls: [{ id: "1", type: "function", function: { name: "x", arguments: "{}" } }],
          },
        ],
      }),
      "kimi-k3.1-pro",
    ),
  );
  assert.equal("temperature" in k31, false);
  assert.equal("top_p" in k31, false);
  assert.equal("n" in k31, false);
  assert.equal("presence_penalty" in k31, false);
  assert.equal("frequency_penalty" in k31, false);
  // k3.1-pro 认完整档位，不能被压成 max
  assert.equal(k31.reasoning_effort, "high");
  // kimi-k3 前缀家族的工具历史补 reasoning_content
  assert.equal(k31.messages[0].reasoning_content, "");

  const k3 = JSON.parse(
    adaptRequestBody(JSON.stringify({ model: "kimi-k3", temperature: 0.7, reasoning_effort: "low" }), "kimi-k3"),
  );
  assert.equal("temperature" in k3, false);
  assert.equal(k3.reasoning_effort, "max");
});

test("models without thinkingConfig use measured levels via reasoning_effort passthrough", () => {
  rememberServerModels([{ modelId: "qwen3.8-max", modelName: "Qwen3.8 Max", supportsThinking: true }]);
  const info = modelInfo("qwen3.8-max");
  assert.ok(Array.isArray(info.measuredLevels) && info.measuredLevels.includes("none"));
  const variants = magpieModel(info).variants;
  assert.deepEqual(Object.keys(variants).sort(), ["high", "low", "max", "medium", "none", "xhigh"]);

  const out = JSON.parse(
    adaptRequestBody(JSON.stringify({ model: "qwen3.8-max", reasoning_effort: "high" }), "qwen3.8-max"),
  );
  assert.equal(out.reasoning_effort, "high");
  assert.equal("lobsterai_options" in out, false);
});

test("transport emulation follows the claimed platform", () => {
  const saved = process.env.LOBSTERAI_CLIENT_PLATFORM;
  delete process.env.LOBSTERAI_CLIENT_PLATFORM;
  try {
    assert.equal(emulationOs("darwin"), "macos");
    assert.equal(emulationOs("win32"), "windows");
    assert.equal(emulationOs("linux"), "windows");
  } finally {
    if (saved !== undefined) process.env.LOBSTERAI_CLIENT_PLATFORM = saved;
  }
});

test("chat requests go out without keyfrom attribution on the URL", async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(String(url));
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  };
  const auth = { access: "token", refresh: "r1", expires: Date.now() + 3_600_000, uid: "u1" };
  await authorizedFetch(
    "https://example.invalid/api/proxy/v1/chat/completions",
    {
      method: "POST",
      body: JSON.stringify({ model: "deepseek-flash", messages: [{ role: "user", content: "hi" }] }),
    },
    { getAuth: async () => auth, fetchImpl },
  );
  assert.equal(seen[0], "https://example.invalid/api/proxy/v1/chat/completions");
});

test("a streaming chat asks for SSE and carries the 9.4 client identity", async () => {
  let init;
  const fetchImpl = async (_, next) => {
    init = next;
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  };
  const auth = { access: "token", refresh: "r1", expires: Date.now() + 3_600_000 };
  await authorizedFetch(
    "https://example.invalid/api/proxy/v1/chat/completions",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "deepseek-flash", stream: true, messages: [] }),
    },
    { getAuth: async () => auth, fetchImpl, clientHeaders: true },
  );
  assert.equal(init.headers.get("accept"), "text/event-stream");
  assert.equal(init.headers.get("content-type"), "application/json");
  assert.equal(
    init.headers.get("x-lobsterai-client-capabilities"),
    "kimi-k3-agentic-v1,thinking-level-control-v1",
  );
  assert.equal(init.headers.get("x-lobsterai-client-version"), "2026.9.4");
});

test("client identity headers are opt-in, never default", async () => {
  let init;
  const fetchImpl = async (_, next) => {
    init = next;
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  };
  const auth = { access: "token", refresh: "r1", expires: Date.now() + 3_600_000 };
  await authorizedFetch(
    "https://example.invalid/api/user/quota",
    { method: "GET" },
    { getAuth: async () => auth, fetchImpl },
  );
  // 9.4 的额度 / 档案 / 登录 / 活动请求一个都不带这两个头
  assert.equal(init.headers.get("x-lobsterai-client-capabilities"), null);
  assert.equal(init.headers.get("x-lobsterai-client-version"), null);
  // 传输层特征仍然在：Electron 自己会带
  assert.match(init.headers.get("user-agent") || "", /LobsterAI\/2026\.9\.4/);
  assert.match(init.headers.get("sec-ch-ua") || "", /"Chromium";v="144"/);
  // 9.4 这几条请求没有 Accept，由 Chromium 补 fetch 的默认值
  assert.equal(init.headers.get("accept"), "*/*");
  assert.equal(init.headers.get("accept-encoding"), "gzip, deflate, br, zstd");
  // 不能是导航那一套：sec-fetch-user / upgrade-insecure-requests 只有地址栏
  // 发起的请求才有，API 调用上出现就是自曝。
  assert.equal(init.headers.get("sec-fetch-dest"), "empty");
  assert.equal(init.headers.get("sec-fetch-user"), null);
  assert.equal(init.headers.get("upgrade-insecure-requests"), null);
});

test("a model without an off level falls back to its default", () => {
  const thinking = {
    options: [
      { level: "high", openclawLevel: "high" },
      { level: "max", openclawLevel: "xhigh" },
    ],
    defaultLevel: "high",
  };
  assert.equal(resolveThinkingLevel(thinking, "none"), "high");
  assert.equal(resolveThinkingLevel(thinking, "off"), "high");
});
