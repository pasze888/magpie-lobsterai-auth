export const PROVIDER = "lobsterai";
export const PROVIDER_NAME = "LobsterAI";

export const SERVER_BASE = "https://lobsterai-server.youdao.com";
export const PROXY_BASE = `${SERVER_BASE}/api/proxy/v1`;
export const LOGIN_FALLBACK_URL = "https://lobsterai.youdao.com/portal#/login";
export const LOGIN_URL_LOOKUP =
  "https://api-overmind.youdao.com/openapi/get/luna/hardware/lobsterai/prod/login-url";
export const ICON_URL =
  "https://raw.githubusercontent.com/netease-youdao/LobsterAI/main/public/logo.png";

// LobsterAI 2026.11.16 is the client this plugin was checked against.
// The server uses these values for diagnostics and feature negotiation.
export const CLIENT_VERSION = "2026.11.16";

// 桌面端 UA 里的 Chromium/Electron 版本（与 2026.11.16 桌面端一致）。
export const CHROME_MAJOR = "150";
export const CHROME_FULL_VERSION = "150.0.7871.250";
export const ELECTRON_VERSION = "43.5.0";
const UA_TAIL = `Chrome/${CHROME_FULL_VERSION} Electron/${ELECTRON_VERSION} Safari/537.36`;

export const WINDOWS_CLIENT_USER_AGENT = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) LobsterAI/${CLIENT_VERSION} ${UA_TAIL}`;
export const MAC_CLIENT_USER_AGENT = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) LobsterAI/${CLIENT_VERSION} ${UA_TAIL}`;

// Chromium 客户端提示。GREASE 品牌在前、Chromium 品牌在后，与 Chromium 一致
// （Electron 不自称 Google Chrome，所以不带该品牌）。
export const SEC_CH_UA = `"Not_A Brand";v="24", "Chromium";v="${CHROME_MAJOR}"`;

// 官方只发布 macOS(dmg) 与 Windows(nsis) 构建，没有 Linux 版（见 electron-builder.json）。
// 所以在 linux 等非 win/mac 宿主上伪装成 Windows，避免 UA / client hints 暴露一个官方
// 根本不存在的平台。真实平台是 win32/darwin 时保持原样。可用
// LOBSTERAI_CLIENT_PLATFORM=win32|darwin 覆盖。
export function claimedPlatform(platform = typeof process !== "undefined" ? process.platform : "win32") {
  const env = typeof process !== "undefined" && process.env ? process.env : {};
  const normalized = String(env.LOBSTERAI_CLIENT_PLATFORM ?? "").trim().toLowerCase();
  if (normalized === "darwin" || normalized === "mac" || normalized === "macos") return "darwin";
  if (normalized === "win32" || normalized === "win" || normalized === "windows") return "win32";
  if (platform === "win32" || platform === "darwin") return platform;
  return "win32";
}

export function desktopUserAgent(platform = typeof process !== "undefined" ? process.platform : "win32") {
  return claimedPlatform(platform) === "darwin" ? MAC_CLIENT_USER_AGENT : WINDOWS_CLIENT_USER_AGENT;
}

export function clientHintsPlatform(platform = typeof process !== "undefined" ? process.platform : "win32") {
  return claimedPlatform(platform) === "darwin" ? "macOS" : "Windows";
}

// wreq 的 os 决定原生层的平台指纹；必须与 UA / client hints 声称的平台一致。
export function emulationOs(platform = typeof process !== "undefined" ? process.platform : "win32") {
  return claimedPlatform(platform) === "darwin" ? "macos" : "windows";
}

export const CLIENT_CAPABILITIES = [
  "virtual-models-v1",
  "kimi-k3-agentic-v1",
  "thinking-level-control-v1",
  "upstream-error-details-v1",
  "context-window-selection-v1",
].join(",");

export const CLIENT_CAPABILITIES_HEADER = "X-LobsterAI-Client-Capabilities";
export const CLIENT_VERSION_HEADER = "X-LobsterAI-Client-Version";
export const ENTERPRISE_MODE_HEADER = "X-LobsterAI-Account-Mode";
export const ENTERPRISE_ID_HEADER = "X-LobsterAI-Enterprise-Id";
export const NPM = "@ai-sdk/openai-compatible";
export const ANTHROPIC_NPM = "@ai-sdk/anthropic";
export const GOOGLE_NPM = "@ai-sdk/google";

// Magpie's per-provider in-flight cap. 4 is the pre-0.5.0 default and stays
// loose on purpose: the official client has no global request cap. Override
// with `magpie plugin options lobsterai '{"maxConcurrency":N}'`.
export const DEFAULT_MAX_CONCURRENCY = 4;
// 输出上限。接口的 maxTokens 字段恒为 null，靠实测：18 个可用模型都接受
// max_tokens=131072（glm-5.3 自报上限就是 [1, 131072]，524288 才 500）。
// 原来的 32768 会截断长回答，而 magpie 会把这个数当 max_output_tokens 广告出去。
export const DEFAULT_OUTPUT = 131_072;
export const ACCESS_LEAD_MS = 2 * 60 * 1000;
export const REFRESH_LEAD_MS = 5 * 60 * 1000;
export const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;
export const LOGIN_URL_CACHE_MS = 10 * 60 * 1000;
export const ROTATED_TOKEN_TTL_MS = 60 * 1000;
export const MAX_SESSION_HEADER_LENGTH = 128;
