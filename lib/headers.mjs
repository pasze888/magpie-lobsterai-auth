// 出站请求的传输层头。放在独立模块里，是为了让 lib/auth.mjs（登录地址查询、
// 登录交换、续期）也能用上同一套头，而不必和 lib/request.mjs 形成循环依赖。
//
// 2026.9.4 的桌面端不带 W3C trace 上下文：没有 traceparent，也没有 x-lobster-*。
// 那套是 2026.10 的 llmUsageContext.ts 才加的，会话字段当时移到了请求头。插件
// 声称 9.4 就不该发它们——否则每个请求都自带一个 9.4 从不会出现的 turn id。

import {
  SEC_CH_UA,
  clientHintsPlatform,
  desktopUserAgent,
} from "./constants.mjs";

// 这里只补 Electron 的 fetch 头，与 Chromium 的取值一致。
export function applyClientTrace(headers) {
  if (!headers.has("accept-language")) headers.set("accept-language", "zh-CN");
  headers.set("sec-fetch-site", "none");
  headers.set("sec-fetch-mode", "no-cors");
  headers.set("sec-fetch-dest", "empty");
  headers.set("priority", "u=4, i");
  return headers;
}

// 不带 Authorization 的传输层头。官方那边这些请求都由 Electron 的网络栈发出，
// UA 与 client hints 一律有，所以登录地址查询、登录交换、续期这三条自己建头的
// 通路也得带上同一套，否则 wreq 关掉默认头之后它们会裸奔。
export function transportHeaders(initHeaders) {
  // 所有平台都伪装成桌面端：完整 Electron UA + 配套的 Chromium 客户端提示，
  // 否则 Magpie 的 Bun 运行时会漏出 `User-Agent: Bun/x` 这个最直白的特征。
  const headers = new Headers(initHeaders);
  headers.set("user-agent", desktopUserAgent(process.platform));
  headers.set("sec-ch-ua", SEC_CH_UA);
  headers.set("sec-ch-ua-mobile", "?0");
  headers.set("sec-ch-ua-platform", `"${clientHintsPlatform(process.platform)}"`);
  if (!headers.has("accept-language")) headers.set("accept-language", "zh-CN");
  // wreq 的 browser 模拟默认发的是**顶层导航**那一套头（Accept 是 text/html…、
  // sec-fetch-mode: navigate、sec-fetch-user: ?1、upgrade-insecure-requests: 1），
  // 这些在官方的 XHR/fetch 上根本不会出现。所以传输层关掉默认头
  // （lib/wreq.mjs 的 disableDefaultHeaders），由这里把要发的头逐个写全。
  // 9.4 的主进程 net.fetch 没显式给 Accept 时，Chromium 补的是 */*。
  if (!headers.has("accept")) headers.set("accept", "*/*");
  if (!headers.has("accept-encoding")) headers.set("accept-encoding", "gzip, deflate, br, zstd");
  // sec-fetch-* 与 priority 也在这里补齐，任何一条出站请求都不会漏。
  return applyClientTrace(headers);
}
