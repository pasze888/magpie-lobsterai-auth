// 上游把错误塞进 200 的 SSE 里（两种帧形态），原样透传会让 magpie 永不故障切换。
// 这里统一判据，并把上游业务码还原成 HTTP 状态码。
//
// errorOf/errorFrame/StreamError 来自 Jasery/opencode-lobster-auth 的
// lib/stream-error.mjs；statusFor/errorResponse 对齐其 lib/proxy.mjs。
// MIT，Copyright (c) 2026 Jasery。见 NOTICE。

const LIMIT_WORDS = /限流|频率|过快|过于频繁|rate ?limit|too many/i;

// LobsterAI 业务码 → HTTP 状态。未知码按 400。
export function statusFor(code, message) {
  if (code === 40100 || code === 40101) return 401;
  if (code === 40300) return 403;
  if (code === 42900) return 429;
  if (LIMIT_WORDS.test(String(message ?? ""))) return 429;
  return 400;
}

// 401 带 expired 让 magpie 给账号打上失效标记；其余状态不带这个头。
export function errorResponse(status, code, message) {
  const headers = new Headers({ "content-type": "application/json" });
  if (status === 401) headers.set("X-Magpie-Sign-In", "expired");
  return new Response(
    JSON.stringify({
      error: { message, type: status === 429 ? "rate_limit_error" : "api_error", code: code || null },
    }),
    { status, headers },
  );
}

// SSE 的两种错误形态共用同一判据，避免首帧与非流式重组的处理分叉。
// event:error 的 data 可以是纯文本；无 event 的错误必须是没有 choices 的 error 信封。
export function errorOf(data) {
  let v;
  try {
    v = JSON.parse(data);
  } catch {
    return { code: 0, message: String(data ?? "") };
  }
  const raw = v?.error ?? v;
  const message =
    typeof raw === "string"
      ? raw
      : String(raw?.message ?? raw?.msg ?? v?.message ?? v?.msg ?? "");
  const code = Number((raw && typeof raw === "object" ? raw.code : undefined) ?? v?.code ?? 0) || 0;
  return { code, message };
}

export function errorFrame(rec) {
  if (!rec) return null;
  // 显式事件优先于 JSON 解析和 choices；标量/null/畸形的普通记录则不算错误。
  if (rec.event !== "error") {
    let v;
    try {
      v = JSON.parse(rec.data);
    } catch {
      return null;
    }
    if (!v || typeof v !== "object" || Array.isArray(v)) return null;
    if (Object.prototype.hasOwnProperty.call(v, "choices") || !v.error) return null;
  }
  const payload = errorOf(rec.data);
  return { ...payload, message: payload.message || "LobsterAI 返回了一个错误" };
}

export class StreamError extends Error {
  constructor(payload) {
    super(payload.message);
    this.name = "StreamError";
    this.payload = payload;
  }
}
