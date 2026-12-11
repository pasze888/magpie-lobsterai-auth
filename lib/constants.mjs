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
export const WINDOWS_CLIENT_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) LobsterAI/2026.11.16 Chrome/150.0.7871.250 Electron/43.5.0 Safari/537.36";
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
export const KEYFROM = "magpie";
export const NPM = "@ai-sdk/openai-compatible";
export const ANTHROPIC_NPM = "@ai-sdk/anthropic";
export const GOOGLE_NPM = "@ai-sdk/google";

export const MAX_CONCURRENCY = 4;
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
