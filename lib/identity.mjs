// 只保留「暴露你在把另一个订阅产品转卖给它」的硬签名，去掉与该目标无关的改写。
//
// 真正有意义的不是隐藏 DeepSeek Harness（官方产品本身就是 DSH，抹掉名字只会
// 更不像官方），而是抹掉 Anthropic/OpenAI 订阅通道的强指纹：这些行出现在
// Claude Code / Codex 体系里，说明请求来自别家的订阅转接。
//
// 这些规则来自 WorkBuddy 的请求过滤（实测），对 LobsterAI 未实测，作为兜底最小集
// 保留；真正决定是否被拦的是请求身份头与传输指纹，不是提示词文本。

const FLAGGED = [
  [/x-anthropic-billing-header:[^\n]*\n?/gi, ""],
  [
    /You are Claude Code, Anthropic['’]s official CLI for Claude/gi,
    "You are Claude Code, Anthropic's CLI for Claude",
  ],
  [
    /(?<!the )Codex CLI is an open source project led by OpenAI\./gi,
    "The Codex CLI is an open source project led by OpenAI.",
  ],
];

function applyRules(text, rules) {
  let value = text;
  for (const [pattern, replacement] of rules) value = value.replace(pattern, replacement);
  return value;
}

export function unflagText(text) {
  return applyRules(text, FLAGGED);
}

function mapContent(content, transform) {
  if (typeof content === "string") return transform(content);
  if (!Array.isArray(content)) return content;
  return content.map((part) =>
    part && typeof part.text === "string" && (!part.type || part.type === "text")
      ? { ...part, text: transform(part.text) }
      : part,
  );
}

/**
 * Rewrites the known resale signatures in every message's text content and the
 * system prompt, in place. Tool definitions (`tools[]`) are left untouched; the
 * rewrite is limited to the flagged signatures above.
 */
export function applyIdentity(payload) {
  const messages = Array.isArray(payload.messages) ? payload.messages : [];
  for (const message of messages) {
    if (!message || typeof message !== "object") continue;
    message.content = mapContent(message.content, unflagText);
  }
  if (payload.system !== undefined) {
    payload.system = mapContent(payload.system, unflagText);
  }
  return payload;
}
