# 与官方 2026.9.4 客户端的报文差异

本文记录本插件与官方桌面端 tag `2026.9.4`（Electron 40.2.1 / Chrome 144）在**服务端可见**层面
的逐项核对结果：哪些一致、哪些不一致、哪些还没验证。

- 核对基准：`netease-youdao/LobsterAI` 的 tag `2026.9.4` 源码（本地副本 `LobsterAI-2026.9.4/`），
  含它随包打的 openclaw 补丁 `scripts/patches/v2026.6.1/`。
- 核对口径：**服务端收到的那一发请求**（URL、查询串、请求头、请求体），以及承载它的传输层
  （UA / client hints / TLS profile）。
- 结论摘要：**已核对一致 13 项，服务端可见差异 7 项，另有 2 项此前被误判为差异（已更正），
  未验证 3 项。**

## 一、已核对一致

| 项 | 官方 9.4 出处 | 插件出处 | 备注 |
| --- | --- | --- | --- |
| 聊天 URL `/api/proxy/v1/chat/completions` | `openclawTokenProxy.ts:219`、`:828`（`net.fetch`） | `lib/constants.mjs` `PROXY_BASE` | 一致 |
| `Authorization: Bearer <accessToken>` | `openclawTokenProxy.ts:860-880` | `lib/request.mjs:144` | 一致 |
| `Content-Type`（缺省 `application/json`） | `openclawTokenProxy.ts:866` | `lib/request.mjs:144`、`lib/request.mjs:369-379` | 一致 |
| `X-LobsterAI-Client-Version: 2026.9.4` | `main.ts:6995`（`app.getVersion()`） | `lib/constants.mjs` `CLIENT_VERSION` | 一致 |
| `X-LobsterAI-Client-Capabilities` 两项 | `shared/providers/modelRuntimeProfiles.ts` | `lib/constants.mjs` `CLIENT_CAPABILITIES` | 一致（`kimi-k3-agentic-v1,thinking-level-control-v1`） |
| 聊天 URL **不**带归属字段 | 聊天路径未过 `appendKeyfromQuery` | `index.mjs:51` `endpoint()` | 一致 |
| 模型清单 GET：`Accept: application/json` + 客户端标识头 + URL 拼归属 | `startupCacheWarmup.ts:31-40`、`:84`、`main.ts:5408` | `index.mjs:47`、`lib/request.mjs:163` | 一致 |
| 额度 GET：无客户端标识头、无归属 | `main.ts:7203`、`:7275` | `index.mjs:51` | 一致 |
| 档案摘要 GET：拼归属、无客户端标识头 | `main.ts:7308` | `index.mjs:47` | 一致 |
| `auth/exchange` / `auth/refresh`：body 带 `firstKeyfrom/latestKeyfrom/uuid/userId/version` | `main.ts:5258-5279`、`:7027-7030`、`:5328` | `lib/attribution.mjs` `buildAttribution` | 一致 |
| 签到三发：`placement`/`clientVersion`/`containerApiVersion=2`/`platform`、`Cache-Control: no-store`、action body `{configRevision,idempotencyKey,payload:{}}` | `activity/activityClient.ts`、`shared/activity/constants.ts:1-11` | `lib/checkin.mjs` | 一致 |
| UA 构造规则 `<App>/<ver> Chrome/<chrome> Electron/<electron> Safari/537.36` | Electron v40.2.1 `shell/common/application_info.cc:35-50` | `lib/constants.mjs` | 逐字一致：`LobsterAI/2026.9.4 Chrome/144.0.7559.111 Electron/40.2.1 Safari/537.36` |
| `sec-ch-ua: "Not_A Brand";v="8", "Chromium";v="144"` | Chromium 144 的 GREASE 版本 = major % 3 → 144 % 3 = 0 → `8` | `lib/constants.mjs` `SEC_CH_UA` | 与 wreq-js 自带 `chrome_144` profile 的内置值也一致 |

## 二、官方对同一个聊天 URL 有两条互斥路径

这是本文最重要的一处背景：**两条路径最终打到同一个 URL、同一个 token、同一个 TLS 栈，
但请求头和请求体不一样。**

| | OpenClaw 路径（内置 agent） | cowork 路径（桌面助手） |
| --- | --- | --- |
| 发起方 | 内置 OpenClaw agent 运行时 → 本机 token proxy | cowork 的 Claude Agent SDK（Anthropic 格式）→ 本机 OpenAI 兼容代理 |
| 转发代码 | `openclawTokenProxy.ts:219`、`:807-856` | `coworkOpenAICompatProxy.ts:2717-2740`、`claudeSettings.ts:509` |
| 客户端标识头 | **有** | **无** |
| body `session_id` / `user_message` | **无** | **有** |
| 请求体来源 | OpenClaw 生成的 OpenAI body，原样转发 | Anthropic→OpenAI 转换后再注入两个字段 |
| 其它 | 401 自动续期重试、企业账号头、Gemini thought_signature 补齐 | 模型名重映射、tools 过滤、system 消息合并、`max_tokens` 归一化 |

官方从未把两条路径的字段混在一起发。

## 三、差异清单（服务端可见）

### D1 · 聊天请求混搭了两条路径的字段

- 插件：`index.mjs:371`（`clientHeaders: true` → 带 `X-LobsterAI-Client-*`）
  ＋ `lib/request.mjs:291` `attachSession`（往 body 塞 `session_id` / `user_message`）。
- 服务端能看出：官方 OpenClaw 路径的报文里不会出现 `session_id`/`user_message`；
  官方 cowork 路径的报文里不会出现客户端标识头。插件这组合官方产生不了。
- 建议：**二选一**。插件本身是 agent 侧 provider、请求头已按 OpenClaw 路径对齐，
  推荐保留标识头、去掉 body 的会话字段（见第六节待决项）。

### D2 · `user_message` 的取值规则与官方不同

- 官方 `coworkOpenAICompatProxy.ts:206-232`：取最后一条 user 消息的**第一个 text block**，
  剥掉 `Sender (untrusted metadata)`（`:204`）与 `Local Time Context`（`:202`）前缀，
  **截断到 100 字符**。
- 插件 `lib/request.mjs:344` `lastUserMessage()`：把该消息**所有** text part **拼接**、
  不剥前缀、**不截断**。
- 服务端能看出：同一条提问，官方记的 `user_message` ≤ 100 字，插件可能几百上千字。
- 建议：若保留会话字段，就照官方的三条规则改写。

### D3 · 思考档位解析与官方不同

- 官方 `openclaw-extensions/lobsterai-model-compat/requestOptions.ts:26-32`：
  `profile.options.find(o => o.openclawLevel === requestedLevel)?.level ?? profile.defaultLevel`
  —— 只认 `openclawLevel` **精确**匹配，未命中回落 `defaultLevel`。
  官方的 `openclawLevel` 枚举没有 `max`（`thinkingProfileMapping.ts:22-29`、
  `openclaw.plugin.json` 的 schema 同款）。
- 插件 `lib/request.mjs:212` `resolveThinkingLevel()`：额外按 `level` 小写匹配，
  并把 `none`/`off` 映射成 `off` 选项。
- 服务端能看出：`lobsterai_options.thinking.level` 的取值不同。
  例：请求 `none` → 官方给 `defaultLevel`（思考仍开着），插件给 `off`；
  请求 `max` → 官方给 `defaultLevel`，插件给 `max`。

### D4 · Kimi 契约的作用范围与字段

官方随包补丁 `scripts/patches/v2026.6.1/openclaw-kimi-k3-support.patch` 里，
`sanitizeMoonshotKimiK3Payload` 的动作是：删 `thinking`、删 `reasoningEffort`、
`reasoning_effort = "max"`、删 `temperature/top_p/n/presence_penalty/frequency_p`、
给缺 `reasoning_content` 的 assistant tool_calls 补空串。
**只对 kimi-k3 生效**（`isMoonshotKimiK3ModelId` 归一化后等于 `kimik3`）。

- 插件 `lib/request.mjs:187` `stripKimiSampling`：对**整个 Kimi 家族**
  （含 `kimi-k3.1-pro`、`kimi-k2.8-preview`）删 5 个采样字段；官方只在 K3 上删。
- 插件 `lib/request.mjs:250` `applyKimiK3Contract` 额外删了 `stream_options`、把
  `max_completion_tokens` 改写成 `max_tokens`；官方补丁里没有这两步
  （`max_tokens` 是 OpenClaw 模型配置 `maxTokensField` 的事，不在 payload 层改）。
- 服务端能看出：非 K3 的 Kimi 模型上，官方仍会带 `temperature`/`top_p`，插件不带。
- 注意：服务端对整个 Kimi 家族固定采样参数（插件注释里记的 50204）这件事，
  **在 9.4 源码里查不到**——那是插件侧的实测结论，不是官方源码行为。

### D5 · `reasoning` / `reasoningEffort` 的删除范围过大

- 官方：只有 K3 契约删 `reasoningEffort`（`reasoning` 这个 OpenAI 对象根本不在删除名单里）。
- 插件 `lib/request.mjs:245` `removeEffortAliases`：对**所有模型**删 `reasoning` 与 `reasoningEffort`。
- 服务端能看出：调用方用别名表达的思考意图被静默丢掉（官方形状的请求本来就只有
  `reasoning_effort`，所以差异只在别名输入时显现）。

### D6 · `accept-language` 固定 `zh-CN`

- 插件 `lib/headers.mjs:16`、`:35` 写死 `zh-CN`。
- 官方由 Chromium 按宿主语言给出（英文系统是 `en-US`）。
- 服务端能看出：所有插件用户都自报中文，与官方客户端的语言分布不符。

### D7 · `sec-fetch-*` / `priority` / header 顺序未抓包核实

- 插件 `lib/headers.mjs:17-20` 写死 `sec-fetch-site: none`、`sec-fetch-mode: no-cors`、
  `sec-fetch-dest: empty`、`priority: u=4, i`。
- 官方 cowork 路径用的是 `session.defaultSession.fetch`（Chromium fetch，默认 `mode: cors`）；
  OpenClaw 路径用的是 Electron `net.fetch`，其 mode 本次未取证。
- 另外插件按写入顺序发头，Chromium 的 HTTP/2 头顺序另有固定次序 —— 指纹级差异。
- 详见 [已知限制](known-limitations.md) 里"没抓过包"那一条。

## 四、已核实为「不是差异」（避免重复排查）

- **`lobsterai-options-v1` 的门控来源**：官方也是看服务端模型能力
  （`openclawConfigSync.ts:1563-1580` `collectThinkingProfile` 用
  `supportsLobsterAIRequestOptionsV1(requestCapabilities)`，
  `shared/providers/lobsterAIRequestOptions.ts:2`），与插件
  `lib/request.mjs:299` 附近按服务端 `requestCapabilities` 判断一致。
  官方写进 openclaw 配置的 `thinkingProfiles` 也是同一份服务端数据。
- **`lobsterai_options` 整体替换而非合并**：官方 `requestOptions.ts:32-46` 就是整体赋值，插件一致。
- **归属字段落点**（模型清单/档案摘要拼 URL、额度/签到/聊天不拼、登录与续期进 body）：
  与官方 `appendKeyfromQuery` / `withKeyfromBody` 的调用点逐一对上。
- **UA 里的 App 名**：Electron 取的是可执行文件的 ProductName（electron-builder.json 的
  `productName: "LobsterAI"`），所以是 `LobsterAI/2026.9.4` 而不是 package.json 的
  小写 `name`。这条曾经是疑点，已用 Electron v40.2.1 源码确认。

## 五、未验证项

1. **Electron `net.fetch` 的 `sec-fetch-mode`**：没定位到 Electron v40 里 net.fetch 构造请求的
   源码位置，`no-cors` 是按"主进程 fetch 语义"推的（见 D7）。
2. **官方主进程 fetch 是否带 `Cookie`**：官方登录走内嵌浏览器，会话 cookie jar 里可能有
   `lobsterai-server.youdao.com` 的 cookie；Electron 的 net.fetch / session.fetch 是否带上，
   本次未取证。插件一定不带。
3. **ClientHello 逐字节比对**：只确认 wreq-js 存在 `chrome_144` profile 且 `sec-ch-ua`
   内置值一致，没做握手抓包对比（TLS 暂按现状，见
   [已知限制](known-limitations.md)）。

## 六、待决项（改之前要定）

1. **聊天请求对齐哪条官方路径**：D1 的二选一 —— 对齐 OpenClaw 路径（保留标识头、删 body 会话字段），
   还是对齐 cowork 路径（保留会话字段并按 D2 改规则、删两个客户端标识头）。
2. **Kimi 采样参数剥离范围**：收窄到 kimi-k3（照官方补丁），还是保留全家族剥离（插件现状，
   理由是服务端对整个家族固定采样参数）。

## 七、怎么复核这份清单

- 官方 9.4 关键文件：`src/main/libs/openclawTokenProxy.ts`（聊天转发与头）、
  `src/main/libs/coworkOpenAICompatProxy.ts`（cowork 转发、会话字段）、
  `src/main/libs/startupCacheWarmup.ts` + `src/main/main.ts`（清单/额度/档案/登录/归属）、
  `src/main/libs/activity/activityClient.ts`（签到三发）、
  `src/shared/providers/modelRuntimeProfiles.ts`（客户端标识头与 capabilities）、
  `openclaw-extensions/lobsterai-model-compat/`（thinking 档位与 `lobsterai_options`）、
  `scripts/patches/v2026.6.1/openclaw-kimi-k3-support.patch`（K3 请求契约）。
- 插件侧对应：`lib/request.mjs`、`lib/headers.mjs`、`lib/constants.mjs`、`lib/attribution.mjs`、
  `lib/checkin.mjs`、`lib/wreq.mjs`、`index.mjs`。
- 传输层（UA / client hints）除了读官方源码，还可以直接看 Electron v40.2.1 的
  `shell/common/application_info.cc:35-50` 与 Chromium 的 GREASE 版本表。
