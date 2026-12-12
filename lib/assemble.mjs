// 上游给的是 OpenAI 形状的 chat.completion.chunk，只是永远走 SSE。
// 流式请求原样转发（重放窥探阶段暂存的首帧）；非流式请求要把分片拼成
// 一个完整的 chat.completion，否则 AI SDK 会按 JSON 去解析 SSE 而报错。
//
// 来源：Jasery/opencode-lobster-auth 的 lib/assemble.mjs（MIT，Copyright (c) 2026 Jasery），
// 本仓库只做格式化与注释补充。见 NOTICE。

import { randomBytes } from "node:crypto";
import { errorFrame, StreamError } from "./stream-error.mjs";

const enc = new TextEncoder();

function newId() {
  return "chatcmpl-" + randomBytes(12).toString("hex");
}

export async function mergeChunks(records, model) {
  const out = {
    id: newId(),
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [],
    usage: null,
  };
  const choices = new Map();

  for await (const rec of records) {
    const bad = errorFrame(rec);
    if (bad) throw new StreamError(bad);
    if (rec.data === "[DONE]") break;
    let v;
    try {
      v = JSON.parse(rec.data);
    } catch {
      continue;
    }
    if (v?.usage) out.usage = v.usage;
    for (const ch of Array.isArray(v?.choices) ? v.choices : []) {
      if (!ch || typeof ch !== "object") continue;
      const index = Number.isFinite(ch.index) ? ch.index : 0;
      let entry = choices.get(index);
      if (!entry) {
        entry = { content: "", reasoning: "", calls: new Map(), finish: "stop" };
        choices.set(index, entry);
      }
      const d = ch.delta ?? {};
      if (typeof d.content === "string") entry.content += d.content;
      if (typeof d.reasoning_content === "string") entry.reasoning += d.reasoning_content;
      for (const tc of Array.isArray(d.tool_calls) ? d.tool_calls : []) {
        const i = tc.index ?? 0;
        let c = entry.calls.get(i);
        if (!c) {
          c = { id: "", type: "function", function: { name: "", arguments: "" } };
          entry.calls.set(i, c);
        }
        if (tc.id) c.id = tc.id;
        if (tc.type) c.type = tc.type;
        if (tc.function?.name) c.function.name = tc.function.name;
        if (typeof tc.function?.arguments === "string") c.function.arguments += tc.function.arguments;
      }
      if (ch.finish_reason) entry.finish = ch.finish_reason;
    }
  }

  if (choices.size === 0) {
    choices.set(0, { content: "", reasoning: "", calls: new Map(), finish: "stop" });
  }
  out.choices = [...choices.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([index, entry]) => {
      const message = { role: "assistant", content: entry.content };
      if (entry.reasoning) message.reasoning_content = entry.reasoning;
      if (entry.calls.size > 0) {
        message.tool_calls = [...entry.calls.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([, c]) => c);
        // OpenAI 的约定：只有工具调用时 content 为 null
        if (!entry.content) message.content = null;
      }
      return { index, message, finish_reason: entry.finish };
    });
  return out;
}

// 把记录重新编码成 SSE；成功也带 kept，让 magpie 清掉账号上的失效标记。
export function streamFromRecords(records) {
  const body = new ReadableStream({
    async start(controller) {
      try {
        for await (const rec of records) {
          if (rec.data === "[DONE]") break;
          const event = rec.event ? `event: ${rec.event}\n` : "";
          const data = rec.data.split("\n").map((line) => `data: ${line}`).join("\n");
          controller.enqueue(enc.encode(`${event}${data}\n\n`));
        }
        controller.enqueue(enc.encode("data: [DONE]\n\n"));
        controller.close();
      } catch (e) {
        controller.error(e);
      }
    },
    cancel() {
      records.return?.();
    },
  });
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      "X-Magpie-Sign-In": "kept",
    },
  });
}
