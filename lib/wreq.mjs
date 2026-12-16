// 出站请求统一走 wreq-js：Rust + BoringSSL，伪装 Chrome 的 TLS 握手（JA3/JA4）
// 并走 HTTP/2。Magpie 的插件宿主是 Bun，Bun 原生 fetch 的 ClientHello 不像 Chrome
// （无 GREASE/ALPS/ECH、走 h1），请求头怎么改都补不上这一层，所以这里不用全局 fetch。
//
// 按需求**不做回退**：wreq-js 加载不了就让插件直接失败，而不是悄悄退回 Bun fetch。
// 代理暂不处理（wreq 的 fetch 不经过 Magpie 的全局代理路由）。

import { fetch as wreqFetchRaw } from "wreq-js";

import { emulationOs } from "./constants.mjs";

// 与 UA 声称的 Chrome 大版本逐字一致：官方 2026.9.4 是 Chrome 144/Electron 40.2.1，
// wreq 的 profile 表里确实有 chrome_144（范围 chrome_100 … chrome_149）。
export const WREQ_BROWSER = "chrome_144";

// os 决定原生层的平台指纹，必须与 UA / client hints 声称的平台一致：
// macOS 宿主用 macos，其余（含伪装成 Windows 的 Linux）用 windows。
export function wreqFetch(input, init = {}) {
  return wreqFetchRaw(input, { browser: WREQ_BROWSER, os: emulationOs(), ...init });
}
