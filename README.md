# lobai-bridge

[![npm](https://img.shields.io/npm/v/@pasze888/lobai-bridge)](https://www.npmjs.com/package/@pasze888/lobai-bridge)
[![CI](https://github.com/pasze888/magpie-lobsterai-auth/actions/workflows/test.yml/badge.svg)](https://github.com/pasze888/magpie-lobsterai-auth/actions/workflows/test.yml)
[![license](https://img.shields.io/npm/l/@pasze888/lobai-bridge)](LICENSE)

把 **网易有道 LobsterAI（有道龙虾）** 的套餐模型接入 Magpie / OpenCode。

[English](README.en.md) · [更新日志](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/CHANGELOG.md) · [参与贡献](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/CONTRIBUTING.md) · [问题反馈](https://github.com/pasze888/magpie-lobsterai-auth/issues)

插件 id：`lobsterai`。登录后，Magpie 里会出现 `lobsterai/<模型>`，例如
`lobsterai/deepseek-flash`、`lobsterai/qwen3.8-max`、`lobsterai/kimi-k3`。

> 非官方项目，与网易有道没有隶属关系。它使用 LobsterAI 自己的账号、登录流程和模型接口；
> 上游接口属于未公开协议，可能随 LobsterAI 更新而变化。
> LobsterAI 的账号限制提示明确要求不要通过第三方插件转接额度，使用本插件可能导致账号受限。

参考：[Magpie 插件文档](https://usemagpie.ai/docs/zh/plugins) · [LobsterAI 开源仓库](https://github.com/netease-youdao/LobsterAI)

## 能做什么

- **浏览器登录 / 粘贴回调地址 / Token 兜底**：三种登录方式，覆盖本机、Docker、远程服务器。
- **动态模型列表**：登录后读取账号可用的套餐模型，而不是写死一份静态列表。
- **思考档位**：有档位表的走 `lobsterai_options`；没有的按逐模型实测档位透传 `reasoning_effort`，
  并遵守 Kimi 家族（整族固定采样参数、仅 `kimi-k3` 强制 max）的请求契约。
- **自动续期**：提供 `auth.refresh`，并在请求前检查 JWT 过期时间。
- **积分用量**：合计套餐池和签到/活动赠送积分，在账号卡片和 `magpie quota` 中显示真实余额。
- **每日签到**：提供 `auth.checkin`，手动或每天自动领取 LobsterAI 的每日签到积分。
- **多账号 / 企业账号**：按 Magpie 账号作用域工作；识别企业上下文并发送对应头。
- **更贴近官方客户端**：完整桌面端 UA + client hints、trace 头、官方归属字段，出站走
  wreq-js 的 Chrome TLS 握手 + HTTP/2。

## 环境要求

- Magpie（桌面端或 `magpie web`）；每日签到依赖 `auth.checkin`，需要 Magpie 0.1.1083 或更新版本。
- LobsterAI 账号，免费版即可；**不需要**安装 LobsterAI 桌面端。
- 插件在 **Magpie 的 Bun** 里运行；出站依赖 **`wreq-js`**（`dependencies`，napi 预编译
  绑定，无需安装脚本），**不做运行时回退**。支持平台：mac x64/arm64、linux x64/arm64（gnu/musl）、
  win x64/arm64、android arm64。
- Node.js 20.3+ 仅用于源码开发或跑测试。

细节见 [开发](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/development.md) 与
[已知限制](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/known-limitations.md)。

## 安装

先在 [LobsterAI](https://lobsterai.youdao.com/) 官网或桌面端确认账号可用，然后从本 fork 安装：

```bash
magpie plugin add github:pasze888/magpie-lobsterai-auth
```

（本包发布到 npm 后可 `magpie plugin add @pasze888/lobai-bridge`。注意 **本地目录安装不会装依赖**：
`magpie plugin add ./dir` 是就地加载，需要目录里已有 `node_modules`。）

登录并测试：

```bash
magpie plugin login lobsterai
magpie provider test lobsterai
magpie quota
```

在 Magpie 桌面端：打开 **插件 → 添加插件**，填 GitHub 仓库地址或包名；然后在
**供应商 → LobsterAI** 里点登录。

## 登录

支持 **浏览器登录**（本机回调）、**粘贴回调地址**（服务器 / Docker / 远程浏览器）和
**Token 登录**（手动粘贴 access / refresh）。三种方式都用官方登录页换取 token，并支持自动续期。

详见 [登录](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/login.md)。

## 模型 / 用量 / 签到

- **模型与思考档位**：来自 `/api/models/available`；`yd-fast`/`yd-ultra` 是虚拟预设不列出；
  档位按 `thinkingConfig` 与逐模型实测区分。见
  [模型与思考档位](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/models.md)。
- **积分用量**：同时读 `/api/user/quota` 与 `/api/user/profile-summary`，余额取 `totalCreditsRemaining`。
  见 [积分用量](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/usage.md)。
- **每日签到**：走 LobsterAI 活动接口，结果映射 `claimed`/`done`/`inactive`/`failed`，按活动时区
  返回 `until`。见 [每日签到](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/checkin.md)。

## 请求与指纹

插件直连 `https://lobsterai-server.youdao.com/api/proxy/v1`。请求带官方客户端头、trace 上下文、
官方归属字段；出站经 wreq-js 伪装 Chrome TLS + HTTP/2。上游恒 SSE（即使 `stream:false`），
插件负责非流式重组、把流里的错误还原成真状态码。

- 管线、头、环境变量、SSE/错误：[请求管线与指纹](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/request-pipeline.md)
- 官方 Electron/Chrome 版本历史：[客户端版本历史](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/client-version-history.md)
- 与官方 9.4 的逐项核对（一致项 / 差异项 / 未验证项）：[报文差异](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/official-9.4-parity.md)
- 传输/代理/未验证项：[已知限制](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/known-limitations.md)

## 常见问题

**搜不到这个插件？** npm 搜索索引有延迟；直接从 GitHub 安装即可。

**登录成功但模型是空的？** 套餐可能没有可访问模型，或 `/api/models/available` 暂时失败；插件会退回
内置快照，稍后刷新。

**积分比 LobsterAI 客户端少？** 旧版只读 `/api/user/quota`，漏掉签到/活动积分；更新到最新版。

更多（含与 Providers Hub 的关系）见 [常见问题](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/faq.md)。

## 文档

- [登录](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/login.md)
- [模型与思考档位](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/models.md)
- [积分用量](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/usage.md)
- [每日签到](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/checkin.md)
- [请求管线与指纹](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/request-pipeline.md)
- [与官方 9.4 的报文差异](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/official-9.4-parity.md)
- [登录信息与隐私](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/security-privacy.md)
- [常见问题](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/faq.md)
- [客户端版本历史](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/client-version-history.md)
- [相对上游的改动](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/fork-changes.md)
- [已知限制](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/known-limitations.md)
- [开发](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/development.md)

## 开发

```bash
git clone https://github.com/pasze888/magpie-lobsterai-auth.git
cd magpie-lobsterai-auth
bun install
magpie plugin add ./
npm test
npm run check
npm run lint
npm run verify     # test + check + lint
```

> 运行时 Node ≥20.3；`npm run lint` / `npm run verify` 需要 Node `^20.19 || ^22.13 || >=24`（ESLint 10）。

见 [开发](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/development.md)；发布流程见
[CONTRIBUTING.md](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/CONTRIBUTING.md)。

## 第三方代码

`lib/sse.mjs`、`lib/assemble.mjs`、`lib/stream-error.mjs` 改编自
[Jasery/opencode-lobster-auth](https://github.com/Jasery/opencode-lobster-auth)（MIT，
Copyright (c) 2026 Jasery）。完整许可见 [NOTICE](NOTICE)。

## 许可

MIT。见 [LICENSE](LICENSE)。

LobsterAI 名称和图标属于网易有道；本项目只用于标识所接入的服务。