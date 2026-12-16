# 官方客户端版本历史（Electron / Chromium）

本文件记录网易有道 LobsterAI **官方桌面端**用过的 Electron / Chromium（Chrome）
版本，以及随之变化的**请求面**（请求头、请求体、归属字段）。目的是解释本插件
为什么把 UA 固定成某一版、以及哪些"伪装"在技术上做不到一致。

> 结论先行：**当前官方 = Electron 43.5.0 / Chrome 150.0.7871.250，但本插件对齐的是
> tag `2026.9.4` = Electron 40.2.1 / Chrome 144.0.7559.111。** UA、client hints 与
> wreq-js 的 TLS profile 三者都固定在 Chrome 144，逐项一致。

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

- 插件**实现 `2026.9.4`（40.2.1 时代）的请求面**：2 项 capabilities、无 trace 头、
  `session_id`/`user_message` 在请求体、keyfrom 按点位分（模型清单与档案摘要 GET 拼 URL，
  额度 / 签到 / 聊天不拼，登录与续期在 body）。UA 也换成
  `Chrome/144.0.7559.111 Electron/40.2.1`，`Request` 的 `X-LobsterAI-Client-Version`
  为 `2026.9.4`。
- 目标不是"像最新客户端"，而是**服务端看不出差别**：报文里的每个字段都必须是该版本
  真的会发的值。声称 5 项 capabilities 却发不了新版的报文，比降版更可疑。
- TLS 也一致：wreq-js 的 profile 表覆盖 `chrome_100` … `chrome_149`，
  本插件取 `chrome_144`（`lib/wreq.mjs` 的 `WREQ_BROWSER`），与 UA 的
  `Chrome/144.0.7559.111` 对得上。
