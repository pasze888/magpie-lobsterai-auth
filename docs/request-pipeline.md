# 请求管线与指纹

本插件直接连 LobsterAI 的模型代理，不启动桌面客户端：

> 本文描述插件**当前实现**的请求面。与官方 tag `2026.9.4` 客户端的逐项核对结果
> （哪些一致、哪些不一致、哪些未验证）见
> [与官方 9.4 的报文差异](official-9.4-parity.md)。

```text
https://lobsterai-server.youdao.com/api/proxy/v1/chat/completions
```

## 一条请求的处理顺序

1. **去订阅签名**（`lib/identity.mjs`）：只改写会暴露“你在转卖另一个订阅产品”的强签名——
   `x-anthropic-billing-header` 行、`You are Claude Code, Anthropic's official CLI…`、Codex CLI
   那几行。改写范围是所有消息的文本内容（含用户消息与工具结果）以及 `system`，工具定义
   （`tools[]`）不动；**不再**隐藏 DeepSeek Harness 名字（官方产品本身就是 DSH，隐藏它反而更不像官方）。
2. **Kimi / 思考档位改写**（`lib/request.mjs`、`lib/catalog.mjs`）：见 [模型与思考档位](models.md)。
3. **归属字段**（`lib/attribution.mjs`）：`firstKeyfrom`/`latestKeyfrom`=`official`、`version`、
   `uuid`（安装标识）、`userId`（有账号时）。落点按 9.4 的 `appendKeyfromQuery` 调用点分：
   模型清单 GET 与档案摘要 GET 拼在 URL 上，额度 GET、签到接口、聊天 URL 都不拼；
   `auth/exchange`、`auth/refresh` 放在 body 里。见下表。
4. **会话字段**（`attachSession`）：Magpie 的会话 id 由 `chat.params` 钩子传进请求管线，
   和本 turn 的用户消息一起写进请求体的 `session_id` / `user_message`。**不发请求头。**
5. **传输层头**（`lib/headers.mjs` `transportHeaders`）：完整桌面端 UA + Chromium client hints +
   `accept-language` + `accept-encoding` + `accept`（默认 `*/*`）+ `sec-fetch-*` + `priority`。
   wreq 自带的"浏览器默认头"已经关掉（`disableDefaultHeaders`）——它模拟的是一次**顶层导航**，
   `Accept: text/html…`、`sec-fetch-user: ?1`、`upgrade-insecure-requests: 1` 这些出现在 API
   调用上就是自曝，所以头必须由插件逐个写全。`requestHeaders` 在这之上加
   `Authorization`（+ 企业账号两个头）；`X-LobsterAI-Client-Version` / `-Capabilities`
   只由 `withClientIdentity` 在 9.4 会发的那两条通路上补：聊天请求与模型清单 GET。
6. **传输**（`lib/wreq.mjs`）：经 **wreq-js**（Rust + BoringSSL）发出，伪装 Chrome 的 TLS 握手
   （JA3/JA4）并走 HTTP/2。Bun 原生 `fetch` 的 ClientHello 不像 Chrome，请求头补不上这一层。
7. **响应适配**（`lib/request.mjs` + `lib/sse.mjs` / `lib/assemble.mjs` / `lib/stream-error.mjs`）：
   见下节。

## 每个请求带什么

以官方 tag `2026.9.4` 的源码为准。客户端标识头与归属字段都不是全局的，按点位分三种组合：

| 请求 | `X-LobsterAI-Client-*` | keyfrom | 出处 |
|---|---|---|---|
| `POST /api/proxy/v1/chat/completions` | 有 | 无 | `openclawTokenProxy.ts` `buildUpstreamRequestHeaders` |
| `GET /api/models/available` | 有 | 拼在 URL | `startupCacheWarmup.ts` / `main.ts:5408` |
| `GET /api/user/profile-summary` | 无 | 拼在 URL | `main.ts:7308` |
| `GET /api/user/quota` | 无 | 无 | `main.ts:7203`/`:7275` 直接 `fetchWithAuth` |
| 签到三发（`slot` / `context` / `actions`） | 无 | 无 | `activityClient.ts` 只带 placement 等参数 |
| `POST /api/auth/exchange`、`auth/refresh` | 无 | body | `withKeyfromBody` |

聊天请求另有：`Accept`（`stream:true` 时为 `text/event-stream`）、`Content-Type: application/json`，
body 里带 `session_id` / `user_message`。

每个请求都带：`Authorization: Bearer <access token>`、完整桌面端 UA
（`LobsterAI/2026.9.4 Chrome/144.0.7559.111 Electron/40.2.1`）与配套的 `sec-ch-ua`
（`"Not_A Brand";v="8", "Chromium";v="144"`）/ `sec-ch-ua-mobile` / `sec-ch-ua-platform`、
`accept-language`、`accept-encoding: gzip, deflate, br, zstd`、`sec-fetch-site/mode/dest`、
`priority`。这几项在 9.4 里由 Electron 自己的网络栈加，插件必须补，否则会漏出 Bun 的特征。

`Accept` 只有两处例外：模型清单 GET 是 `application/json`（`buildServerModelCapabilityHeaders`），
流式聊天是 `text/event-stream`；其余请求 9.4 不设 `Accept`，由 Chromium 补 fetch 的默认值
`*/*`。签到三发另带 `Cache-Control: no-store`（`activityClient.ts`）。

**不发**：`traceparent`、`x-lobster-turn-id`、`x-lobster-user-message`、`x-lobster-session-id`。
这套 trace 上下文与请求头形式的会话字段都是官方 2026.10 才加的，9.4 没有。

官方客户端的 Electron/Chrome 版本历史、以及这些头是从哪一版开始变化的，见
[客户端版本历史](client-version-history.md)。

## SSE 与错误

- 上游**永远以 SSE 作答**，即使请求写了 `stream:false`。插件对非流式请求把分片重组成一个完整的
  `chat.completion`；对流式请求重放窥探到首帧后继续转发。
- 上游把错误塞进 **200 的流里**。插件先窥探到第一条带 `choices` 的帧：若是错误帧，还原成真正的
  HTTP 状态 —— `40100`→401、`40300`→403、`42900`/限流措辞→429，其余→400。
- 401 带 `X-Magpie-Sign-In: expired`（让 Magpie 标记账号失效）；成功/续期带 `kept`。
- 流式请求一旦开始输出就改不了状态码，中途错误以错误事件原样保留。

## 平台伪装

官方只发布 macOS(dmg) 与 Windows(nsis) 构建，没有 Linux 版。因此非 win/mac 宿主默认**伪装成
Windows**（UA、client hints、签到 `platform` 三者一致），不发官方不存在的 Linux 平台。

## 环境变量

- `LOBSTERAI_CLIENT_PLATFORM=win32|darwin`：覆盖声称的平台（默认：win32/darwin 保持真实，其它→win32）。
- `LOBSTERAI_INSTALLATION_UUID`：固定安装 uuid；否则自动生成并持久化。默认写到
  `<magpie-config-dir>/plugin-data/lobai-bridge/installation.json`（目录 0700、文件 0600）；
  没有 Magpie 配置目录时退回 `$XDG_CONFIG_HOME/lobai-bridge/` 或 `~/.config/lobai-bridge/`。
  旧路径的文件会在首次读取时迁移，安装标识不变。
- `MAGPIE_CONFIG_DIR`：覆盖 Magpie 配置目录（测试/非常规安装）；也接受父目录（其下的
  `magpie/` 存在时）。
- `LOBSTERAI_DEBUG=1`：把回退 / 失败原因打印到 stderr（`[lobai-bridge] ...`），用于排查
  模型回退、续期保留、签到回退等；输出会去掉 token、auth 头和安装 uuid，默认关闭。

## 传输依赖

出站依赖 `wreq-js`（`dependencies`，napi 预编译绑定，无需安装脚本）。**不做运行时回退**：
binding 加载失败 = 插件报错。代理暂未接管（wreq 的请求不经过 Magpie 的全局代理）。见
[已知限制](known-limitations.md)。