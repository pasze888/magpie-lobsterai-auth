# 官方客户端版本历史（Electron / Chromium）

本文件记录网易有道 LobsterAI **官方桌面端**用过的 Electron / Chromium（Chrome）
版本，以及随之变化的**请求面**（请求头、请求体、归属字段）。目的是解释本插件
为什么把 UA 固定成某一版、以及哪些"伪装"在技术上做不到一致。

> 结论先行：**当前官方 = Electron 43.5.0 / Chrome 150.0.7871.250。本插件的
> UA 固定为 Chrome 150.0.7871.250。** 传输层用 wreq-js，最高只到 `chrome_149`
> profile，所以 TLS 与 UA 之间存在一个 Chrome 大版本差（150 vs 149）——这是工具
> 能力上限，接受它，不要为了迁就 TLS 把 UA 降到 149。

## 版本时间线

| 阶段 | Electron | Chromium / Chrome | 备注 |
| --- | --- | --- | --- |
| `v0.2.4`（2026-03-12）起，直到 tag `2026.9.3` 一批 | **40.2.1** | **144.0.7559.111** | 一直未动 |
| commit `a9b575e2`（2026-09-01，`fix(openclaw): support v2026.8.1 on Electron 43`）起 | 40.2.1 → **43.5.0** | 144 → **150** | `package.json` patch：`"electron": "40.2.1"` → `"43.5.0"` |
| tag `2026.9.14` 之后到 `2026.12.3` | **43.5.0** | **150.0.7871.250** | 稳定未再变 |
| （参考：本机 Electron 44.11.2） | 44.11.2 | 152.0.7977.169 | 仅作对照 |

要点：

- Chrome 版本**不写死在源码里**，来自 Electron 内置的 Chromium；Electron 一升，
  Chrome 大版本随之变。所以"改 Chrome 版本"= 改 Electron 版本。
- 官方源码里能看到的真实 UA（`src/main/libs/agentBrowserHost.test.ts`）：
  `… LobsterAI/<ver> Chrome/150.0.7871.250 Electron/43.5.0 Safari/537.36`。
- 历史上只发生过**一次**这种升级：40.2.1（Chrome 144）→ 43.5.0（Chrome 150）。

数据来源：

- Electron 发布表：`https://releases.electronjs.org/release/v40.2.1`、
  `https://releases.electronjs.org/history/2026-02-05`（Chromium `144.0.7559.111`）。
- 本仓库（`netease-youdao/lobsterai`）用 `gh` 逐 tag 读 `package.json` 的
  `devDependencies.electron`，以及 `commits/a9b575e2` 的 `package.json` patch。

## 请求面随版本的变化

40.2.1 时代（tag `2026.9.3`）与现在（`2026.12.3`）对比：

| 维度 | 2026.9.3（Electron 40.2.1 / Chrome 144） | 2026.12.3（Electron 43.5.0 / Chrome 150） |
| --- | --- | --- |
| API 基址 / 路径 | `lobsterai-server.youdao.com` + `/api/proxy/v1/chat/completions` | 相同 |
| 基础头 | `Authorization`、`Content-Type`、`X-LobsterAI-Client-Version`、`X-LobsterAI-Client-Capabilities`、`Accept` | 相同 |
| **Capabilities 头的值** | `kimi-k3-agentic-v1,thinking-level-control-v1`（**2 项**） | 再加 `virtual-models-v1`、`upstream-error-details-v1`、`context-window-selection-v1`（**5 项**） |
| **trace 头** | **无**（`llmUsageContext.ts` 不存在） | `traceparent` + `x-lobster-session-id` / `-turn-id` / `-user-message` / `-model-preset` |
| **session / 用户消息** | 放进 **JSON body**：`session_id` / `user_message`（`coworkOpenAICompatProxy.ts`，给服务端记日志） | 改为 **请求头** `x-lobster-*` |
| 登录 / 续期 | `/api/auth/exchange`、`/api/auth/refresh`，body 带 `authCode` + `firstKeyfrom/latestKeyfrom/uuid/userId/version` | 相同 |
| UA 里的 Chrome / Electron | Chrome **144.0.7559.111** / Electron 40.2.1 | Chrome **150.0.7871.250** / Electron 43.5.0 |

时间点（用 `gh api contents?ref=<tag>` 探测文件是否存在/内容）：

- `src/main/libs/llmUsageContext.ts`（trace 头）：`2026.9.3` **不存在** →
  `2026.10.13` **已存在**。即 trace 三元组是 2026 年 10 月才加的。
- Capabilities：`2026.9.3` 为 2 项；`2026.10.30` 已含 `virtual-models-v1`；
  `2026.12.3` 为 5 项。

## 对本插件的含义

- 本插件实现的是**新版（DeepSeek Harness 之后）**的请求面：**5 项 capabilities +
  trace 三元组 + `x-lobster-*` 头 + keyfrom/uuid/userId**。这与**当前官方一致**，
  但与 40.2.1 时代不同。
- 因此要"伪装成老的 40.2.1 客户端"并不能只改 UA：还得把 capabilities 退回 2 项、
  去掉 trace 头、把 session/user_message 放回 body，并且 TLS 也要是 Chrome 144
  （wreq 没有）。三者凑不齐，实际不可行。
- 传输层用 wreq-js 伪装 Chrome TLS，最高 `chrome_149`；官方是 Chrome 150。
  于是只能二选一：
  1. **UA 保持 150（= 当前官方真实值），TLS 停在 149** —— 本插件采用；牺牲
     UA/TLS 的版本一致性，保住最可靠的"UA 与官方逐字一致"。
  2. UA 也降到 149 —— UA 与 TLS 自洽，但 UA 既不是当前官方(150)、也不是老官方(144)，
     等于自报一个官方从未发布的版本。不推荐。
