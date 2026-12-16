import {
  ACCESS_LEAD_MS,
  CLIENT_CAPABILITIES,
  CLIENT_CAPABILITIES_HEADER,
  CLIENT_VERSION,
  CLIENT_VERSION_HEADER,
  ENTERPRISE_ID_HEADER,
  ENTERPRISE_MODE_HEADER,
  PROVIDER,
  REQUEST_OPTIONS_CAPABILITY,
  ROTATED_TOKEN_TTL_MS,
  SEC_CH_UA,
  clientHintsPlatform,
  desktopUserAgent,
} from "./constants.mjs";
import { refreshTokens, tokenExpiry } from "./auth.mjs";
import { readAuth, authState } from "./auth-state.mjs";
import { modelInfo } from "./catalog.mjs";
import { applyIdentity } from "./identity.mjs";
import { SIGN_IN, signedOut } from "./errors.mjs";
import { debug } from "./log.mjs";
import { asRecord, parseJson } from "./util.mjs";
import { sse, chain } from "./sse.mjs";
import { mergeChunks, streamFromRecords } from "./assemble.mjs";
import { errorFrame, StreamError, statusFor, errorResponse } from "./stream-error.mjs";

const refreshing = new Map();
const rotated = new Map();

export function accessUsable(access, expires, lead = ACCESS_LEAD_MS) {
  if (typeof access !== "string" || !access) return false;
  const end = Number(expires) || tokenExpiry(access);
  return !end || end - Date.now() > lead;
}

function pruneRotated() {
  const now = Date.now();
  for (const [key, value] of rotated) {
    if (value.until <= now) rotated.delete(key);
  }
}

function rememberRotated(refresh, next) {
  pruneRotated();
  rotated.set(refresh, {
    ...next,
    until: Date.now() + ROTATED_TOKEN_TTL_MS,
  });
}

function latestAuth(auth, latest) {
  const base = authState(auth);
  const newer = authState(latest);
  const current =
    base && newer
      ? {
          ...base,
          ...newer,
          access: newer.access || base.access,
          refresh: newer.refresh || base.refresh,
          expires: Number(newer.expires) || Number(base.expires) || tokenExpiry(newer.access || base.access),
        }
      : newer ?? base;
  if (!current?.refresh) return current;
  pruneRotated();
  const rotatedEntry = rotated.get(current.refresh);
  if (rotatedEntry && rotatedEntry.access) {
    return {
      ...current,
      access: rotatedEntry.access,
      refresh: rotatedEntry.refresh,
      expires: Number(rotatedEntry.expires) || tokenExpiry(rotatedEntry.access),
    };
  }
  return current;
}

async function saveAuth(client, auth, next) {
  if (!client?.auth?.set) return;
  try {
    await client.auth.set({
      path: { id: PROVIDER },
      body: {
        ...auth,
        access: next.access,
        refresh: next.refresh,
        expires: next.expires,
      },
    });
  } catch (error) {
    // The in-memory rotated-token cache still keeps this process usable.
    debug("auth.save.failed", { message: error?.message });
  }
}

export async function refreshAuth(auth, { getAuth, client, fetchImpl = fetch } = {}) {
  const current = latestAuth(auth, await readAuth(getAuth));
  if (!current?.refresh) {
    throw signedOut("LobsterAI 账号没有 refresh token，请重新登录");
  }
  const key = current.refresh;
  const pending = refreshing.get(key);
  if (pending) {
    const result = await pending;
    return { ...current, ...result, expires: Number(result.expires) || tokenExpiry(result.access) };
  }
  const promise = (async () => {
    const tokens = await refreshTokens(key, fetchImpl);
    const next = {
      access: tokens.access,
      refresh: tokens.refresh,
      expires: tokenExpiry(tokens.access),
    };
    rememberRotated(key, next);
    rememberRotated(tokens.refresh, next);
    return next;
  })();
  refreshing.set(key, promise);
  try {
    const next = await promise;
    if (getAuth) {
      const now = authState(await readAuth(getAuth));
      if (now?.refresh === key) {
        await saveAuth(client, current, next);
      }
    } else {
      await saveAuth(client, current, next);
    }
    return { ...current, ...next };
  } finally {
    refreshing.delete(key);
  }
}

export async function freshAuth(auth, ctx) {
  const latest = await readAuth(ctx.getAuth);
  const current = latestAuth(auth, latest);
  if (!current) throw signedOut("LobsterAI 账号未登录，请重新登录");
  if (accessUsable(current.access, current.expires)) return current;
  return refreshAuth(current, ctx);
}

export function requestHeaders(access, initHeaders, auth) {
  const headers = new Headers(initHeaders);
  headers.delete("x-api-key");
  headers.delete("x-goog-api-key");
  headers.delete("api-key");
  headers.set("authorization", `Bearer ${access}`);
  // 客户端标识头不在这里设：9.4 只有两处报文带它们，见 withClientIdentity。
  // 所有平台都伪装成桌面端：完整 Electron UA + 配套的 Chromium 客户端提示，
  // 否则 Magpie 的 Bun 运行时会漏出 `User-Agent: Bun/x` 这个最直白的特征。
  headers.set("user-agent", desktopUserAgent(process.platform));
  headers.set("sec-ch-ua", SEC_CH_UA);
  headers.set("sec-ch-ua-mobile", "?0");
  headers.set("sec-ch-ua-platform", `"${clientHintsPlatform(process.platform)}"`);
  if (!headers.has("accept-language")) headers.set("accept-language", "zh-CN");
  if (auth?.enterpriseId) {
    headers.set(ENTERPRISE_MODE_HEADER, "enterprise");
    headers.set(ENTERPRISE_ID_HEADER, String(auth.enterpriseId));
  }
  if (!headers.has("accept")) headers.set("accept", "application/json");
  return headers;
}

// 2026.9.4 只有两处报文带 X-LobsterAI-Client-Version / -Capabilities：聊天代理
// 发往上游的那一发（openclawTokenProxy.ts buildUpstreamRequestHeaders）和模型
// 清单的 GET（startupCacheWarmup.ts buildServerModelCapabilityHeaders）。额度、
// 档案摘要、登录、活动这些请求一个都不带——多发这两个头，等于在 9.4 不会自报
// 身份的地方额外自报一次。
export function withClientIdentity(headers) {
  headers.set(CLIENT_CAPABILITIES_HEADER, CLIENT_CAPABILITIES);
  headers.set(CLIENT_VERSION_HEADER, CLIENT_VERSION);
  return headers;
}

export function normalizeModelId(id) {
  return String(id ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function isKimiK3(id) {
  const normalized = normalizeModelId(id);
  return normalized === "kimik3" || normalized === "kimik3youdaoinner";
}

// Kimi 家族（kimi-k3 / kimi-k3.1-pro / kimi-k2.8-preview …）的采样参数由服务端
// 固定：temperature=1、top_p=0.95、两个 penalty=0。客户端带的默认温度会被回
// 50204 invalid temperature。整个家族都要删，不只是 kimi-k3 本身。
export function isKimiFamily(id) {
  return /^kimi-/i.test(String(id ?? ""));
}

const KIMI_SAMPLING_FIXED = ["temperature", "top_p", "n", "presence_penalty", "frequency_penalty"];

export function stripKimiSampling(payload) {
  if (!asRecord(payload)) return payload;
  for (const field of KIMI_SAMPLING_FIXED) delete payload[field];
  return payload;
}

// 历史里的 assistant tool_calls 缺 reasoning_content 时补空串；只覆盖 kimi-k3
// 前缀家族（含 kimi-k3.1-pro），保留已有内容，不覆盖调用方提供的思考。
export function repairKimiToolHistory(payload, modelId) {
  if (!asRecord(payload) || !Array.isArray(payload.messages)) return payload;
  if (!/^kimi-k3(?:$|[-.])/i.test(String(modelId ?? payload.model ?? ""))) return payload;
  for (const message of payload.messages) {
    if (
      asRecord(message) &&
      message.role === "assistant" &&
      Array.isArray(message.tool_calls) &&
      message.tool_calls.length > 0 &&
      !("reasoning_content" in message)
    ) {
      message.reasoning_content = "";
    }
  }
  return payload;
}

export function resolveThinkingLevel(thinking, requested) {
  const options = thinking?.options ?? [];
  const wanted = String(requested ?? "").trim().toLowerCase();
  if (wanted === "none" || wanted === "off") {
    const off = options.find((option) => option.level === "off");
    if (off) return off.level;
  }
  if (wanted) {
    const byLevel = options.find((option) => option.level.toLowerCase() === wanted);
    if (byLevel) return byLevel.level;
    const byOpenClaw = options.find(
      (option) => String(option.openclawLevel ?? "").toLowerCase() === wanted,
    );
    if (byOpenClaw) return byOpenClaw.level;
  }
  return (
    thinking?.defaultLevel ??
    options.find((option) => option.level !== "off")?.level ??
    options[0]?.level
  );
}

const KIMI_K3_FIXED_SAMPLING_FIELDS = [
  "temperature",
  "top_p",
  "n",
  "presence_penalty",
  "frequency_penalty",
];

// 9.4 只产生 reasoning_effort 这一个字段（OpenClaw 的 compat 映射），既没有
// reasoningEffort 别名，也没有 OpenAI 的 reasoning 对象。整个删掉，而不是只删
// reasoning.effort 再把 reasoning.summary 之类原样带给服务端。
function removeEffortAliases(payload) {
  delete payload.reasoningEffort;
  delete payload.reasoning;
}

export function applyKimiK3Contract(payload) {
  if (!asRecord(payload)) return payload;
  delete payload.thinking;
  removeEffortAliases(payload);
  delete payload.lobsterai_options;
  for (const field of KIMI_K3_FIXED_SAMPLING_FIELDS) delete payload[field];
  delete payload.stream_options;
  if (payload.max_completion_tokens !== undefined && payload.max_tokens === undefined) {
    payload.max_tokens = payload.max_completion_tokens;
  }
  delete payload.max_completion_tokens;
  payload.reasoning_effort = "max";

  if (Array.isArray(payload.messages)) {
    for (const message of payload.messages) {
      if (
        asRecord(message) &&
        message.role === "assistant" &&
        Array.isArray(message.tool_calls) &&
        message.tool_calls.length > 0 &&
        !("reasoning_content" in message)
      ) {
        message.reasoning_content = "";
      }
    }
  }
  return payload;
}

export function adaptRequestBody(text, modelId, session) {
  if (typeof text !== "string" || !text.trim()) return text;
  const payload = parseJson(text);
  if (!asRecord(payload)) return text;
  applyIdentity(payload);
  return adaptModelOptions(payload, modelId, session);
}

// 2026.9.4 把会话 id 和 turn 的用户消息放在 body 里给服务端记日志
// （coworkOpenAICompatProxy.ts: "Inject session_id and user_message for
// lobsterai-server logging only"）。10 月之后才改成 x-lobster-* 请求头，
// 插件照新版的头发，等于声称一个 9.4 不存在的契约。
export function attachSession(payload, session) {
  if (!asRecord(payload) || !Array.isArray(payload.messages)) return payload;
  if (session?.id) payload.session_id = session.id;
  const said = lastUserMessage(payload);
  if (said) payload.user_message = said;
  return payload;
}

function adaptModelOptions(payload, modelId, session) {
  attachSession(payload, session);
  const model = modelId ?? payload.model;
  const info = modelInfo(model);
  const kimiK3 = isKimiK3(model);
  // Kimi 家族：先整族删掉被服务端固定的采样参数，再补工具历史的 reasoning_content。
  // 只有 kimi-k3 本身把 reasoning_effort 固定成 max；kimi-k3.1-pro 认完整档位，
  // 压缩成 max 会悄悄改掉用户选的档位。非 k3 的 Kimi 保留 reasoning_effort 透传。
  if (isKimiFamily(model)) {
    stripKimiSampling(payload);
    repairKimiToolHistory(payload, model);
    if (kimiK3) applyKimiK3Contract(payload);
    return JSON.stringify(payload);
  }
  const thinking = info?.thinking ?? null;
  // 门控只看服务端模型自报的 lobsterai-options-v1；清单里查不到 capability
  // 的模型按 9.4 处理：不写 lobsterai_options，档位走 reasoning_effort 透传。
  const supportsRequestOptions =
    Array.isArray(info?.requestCapabilities) &&
    info.requestCapabilities.includes(REQUEST_OPTIONS_CAPABILITY);
  const requested =
    payload.reasoning_effort ??
    payload.reasoningEffort ??
    payload.reasoning?.effort ??
    payload.lobsterai_options?.thinking?.level;
  // 9.4 的 compat 映射只产出 reasoning_effort；别名与 reasoning 对象都不是它
  // 会发的东西，无论模型认不认 lobsterai_options 都要清掉。先取档位再删。
  removeEffortAliases(payload);

  if (thinking && supportsRequestOptions) {
    const level = resolveThinkingLevel(thinking, requested);
    // 9.4 的 applyRequestOptions 整体替换该字段，不合并调用方内容。
    payload.lobsterai_options = { version: 1, thinking: { level } };
    delete payload.reasoning_effort;
  }

  return JSON.stringify(payload);
}

function requestInitWithBody(init, bodyText) {
  const next = { ...init };
  if (bodyText !== undefined) next.body = bodyText;
  return next;
}

function lastUserMessage(payload) {
  const messages = Array.isArray(payload?.messages) ? payload.messages : [];
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!message || message.role !== "user") continue;
    const content = message.content;
    const text =
      typeof content === "string"
        ? content
        : Array.isArray(content)
          ? content.map((part) => (typeof part?.text === "string" ? part.text : "")).join("")
          : "";
    if (text.trim()) return text.trim();
  }
  return "";
}

// 2026.9.4 的桌面端不带 W3C trace 上下文：没有 traceparent，也没有 x-lobster-*。
// 那套是 2026.10 的 llmUsageContext.ts 才加的，会话字段当时移到了请求头。插件
// 声称 9.4 就不该发它们——否则每个请求都自带一个 9.4 从不会出现的 turn id。
// 这里只补 Electron 的导航头，与 Chromium 的取值一致。
export function applyClientTrace(headers) {
  if (!headers.has("accept-language")) headers.set("accept-language", "zh-CN");
  headers.set("sec-fetch-site", "none");
  headers.set("sec-fetch-mode", "no-cors");
  headers.set("sec-fetch-dest", "empty");
  headers.set("priority", "u=4, i");
  return headers;
}

const CLIENT_HEADERS = [
  "sec-fetch-site",
  "sec-fetch-mode",
  "sec-fetch-dest",
  "priority",
];

// 9.4 的上游请求直接从调用方头里转发 Accept 与 Content-Type
// （openclawTokenProxy.ts buildUpstreamRequestHeaders）。调用方没给时才补默认。
function applyTransportHeaders(headers, payload) {
  if (!headers.has("accept")) headers.set("accept", "application/json");
  if (payload && typeof payload === "object") {
    const streaming = payload.stream === true;
    if (streaming && !headers.get("accept")?.includes("text/event-stream")) {
      headers.set("accept", "text/event-stream");
    }
    if (!headers.has("content-type")) headers.set("content-type", "application/json");
  }
  return headers;
}

export async function authorizedFetch(input, init = {}, ctx) {
  const url = input instanceof Request ? input.url : String(input);
  const fetchImpl = ctx.fetchImpl ?? fetch;
  const baseInit =
    input instanceof Request
      ? {
          method: input.method,
          headers: input.headers,
          body: input.body,
          signal: input.signal,
          ...init,
        }
      : { ...init };

  let auth = await readAuth(ctx.getAuth);
  if (!authState(auth)) throw signedOut("LobsterAI 账号未登录，请重新登录");
  auth = await freshAuth(auth, ctx);

  const turn = { id: authState(auth)?.sessionId };
  let bodyText;
  let payload;
  if (typeof baseInit.body === "string") {
    bodyText = adaptRequestBody(baseInit.body, undefined, turn);
  } else if (baseInit.body instanceof Uint8Array) {
    const text = new TextDecoder().decode(baseInit.body);
    const adapted = adaptRequestBody(text, undefined, turn);
    bodyText = adapted === text ? baseInit.body : adapted;
  }
  if (typeof bodyText === "string") payload = parseJson(bodyText);

  const trace = applyClientTrace(new Headers());
  const body = baseInit.body;
  const oneShot = typeof body?.getReader === "function" || typeof body?.[Symbol.asyncIterator] === "function";
  if (bodyText === undefined && body != null) {
    const headers = new Headers(baseInit.headers);
    const type = headers.get("content-type") ?? body.type ?? "";
    const json = /^application\/(?:[\w.-]+\+)?json\s*(?:;|$)/i.test(type);
    if (json && (body instanceof Blob || body instanceof ArrayBuffer || ArrayBuffer.isView(body) || oneShot)) {
      const text = await new Response(body).text();
      const parsed = parseJson(text);
      bodyText = asRecord(parsed) ? adaptModelOptions(parsed, undefined, turn) : text;
      payload = asRecord(parsed) ? parsed : undefined;
      if (!headers.has("content-type")) {
        headers.set("content-type", type);
        baseInit.headers = headers;
      }
    } else if (oneShot) {
      baseInit.duplex = "half";
    }
  }

  const send = (token) => {
    baseInit.signal?.throwIfAborted();
    const next = requestInitWithBody(baseInit, bodyText);
    const headers = requestHeaders(token, baseInit.headers, auth);
    if (ctx.clientHeaders) withClientIdentity(headers);
    applyTransportHeaders(headers, payload);
    if (bodyText !== undefined && bodyText !== body) headers.delete("content-length");
    for (const key of CLIENT_HEADERS) {
      const value = trace.get(key);
      if (value) headers.set(key, value);
    }
    next.headers = headers;
    return fetchImpl(url, next);
  };

  let response = await send(auth.access);
  if (response.status === 401 && oneShot) return response;
  if (response.status === 401) {
    let next;
    try {
      next = await refreshAuth(auth, ctx);
    } catch (error) {
      if (error?.signIn === SIGN_IN.expired) throw error;
      debug("auth.refresh.kept", { message: error?.message });
      const headers = new Headers(response.headers);
      headers.set("X-Magpie-Sign-In", "kept");
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    }
    await response.body?.cancel();
    response = await send(next.access);
  }
  return adaptChatResponse(response, bodyText);
}

// 上游永远以 SSE 作答（即使请求写了 stream:false），且错误藏在 200 的流里。
// 这里统一处理：401 打失效标记；非 SSE 原样返回；SSE 先窥探首帧认错误，
// 再按调用方要不要流式决定「重组非流式」还是「重放首帧继续流」。
async function adaptChatResponse(response, bodyText) {
  if (response.status === 401) {
    const headers = new Headers(response.headers);
    headers.set("X-Magpie-Sign-In", "expired");
    return new Response(response.body, {
      status: 401,
      statusText: response.statusText,
      headers,
    });
  }
  if (!response.ok || !response.body) return response;
  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  if (!contentType.includes("event-stream")) return response;
  const payload = bodyText ? parseJson(bodyText) : null;
  const record = asRecord(payload);
  const wantsStream = record ? payload.stream === true : false;
  return transformSse(response, wantsStream, record ? payload.model : undefined);
}

async function transformSse(response, wantsStream, model) {
  const records = sse(response.body);
  const held = [];
  let bad = null;
  try {
    for (;;) {
      const next = await records.next();
      if (next.done) break;
      const rec = next.value;
      held.push(rec);
      const frame = errorFrame(rec);
      if (frame) {
        bad = frame;
        break;
      }
      if (rec.data === "[DONE]") break;
      let value;
      try {
        value = JSON.parse(rec.data);
      } catch {
        // not JSON, keep sniffing
      }
      if (value && typeof value === "object" && Object.prototype.hasOwnProperty.call(value, "choices")) {
        break;
      }
    }
  } catch (error) {
    await records.return?.();
    throw error;
  }

  if (bad) {
    await records.return?.();
    debug("stream.error", { code: bad.code, message: bad.message });
    return errorResponse(statusFor(bad.code, bad.message), bad.code, bad.message);
  }
  if (wantsStream) {
    return streamFromRecords(chain(held, records));
  }
  try {
    const body = await mergeChunks(chain(held, records), model);
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json", "X-Magpie-Sign-In": "kept" },
    });
  } catch (error) {
    if (error instanceof StreamError) {
      return errorResponse(
        statusFor(error.payload.code, error.payload.message),
        error.payload.code,
        error.payload.message,
      );
    }
    throw error;
  }
}


export const _requestInternals = {
  adaptChatResponse,
  authState,
  latestAuth,
  signedOut,
  transformSse,
};
