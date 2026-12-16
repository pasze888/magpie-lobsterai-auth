# 更新日志

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循
[语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### 变更

- **请求面整体对齐官方 tag `2026.9.4`**（Electron 40.2.1 / Chrome 144），以服务端看到的
  报文为单位，与官方客户端逐字段一致：
  - `X-LobsterAI-Client-Version` 改为 `2026.9.4`；`X-LobsterAI-Client-Capabilities` 收敛到
    该版本自报的两项 `kimi-k3-agentic-v1,thinking-level-control-v1`。
  - UA / `sec-ch-ua` 改为 `Chrome/144.0.7559.111 Electron/40.2.1`（GREASE 变体 `v="8"`）；
    wreq-js 的 TLS profile 同步改为 `chrome_144`，不再用 `chrome_149`。
  - 不再发送 `traceparent`、`x-lobster-turn-id`、`x-lobster-user-message`、`x-lobster-session-id`：
    这套 W3C trace 上下文是官方 2026.10 的 `llmUsageContext.ts` 才加的。
  - 会话 id 与 turn 用户消息改回**请求体**的 `session_id` / `user_message`（9.4 的定义位置）。
  - 归属字段（`firstKeyfrom`/`latestKeyfrom`/`uuid`/`userId`/`version`）按 9.4 的
    `appendKeyfromQuery` 调用点分落：模型清单 GET 与档案摘要 GET 拼在 URL 上，
    `auth/exchange`/`auth/refresh` 放在 body 里；额度 GET、签到接口、聊天 URL 不拼。
  - `X-LobsterAI-Client-Version` / `-Capabilities` 只在 9.4 会发它们的两条通路上补
    （聊天请求、模型清单 GET），额度、档案、登录、签到不再自报客户端标识。
  - `Accept` 在 `stream:true` 时用 `text/event-stream`，`Content-Type` 缺省补 `application/json`，
    与 9.4 转发调用方头的行为一致；其余请求不再自称 `application/json`，与 9.4 一样留给
    Chromium 补 `*/*`。
  - 关掉 wreq-js 自带的浏览器默认头（`disableDefaultHeaders`）：那套模拟的是顶层导航，
    会带出 `Accept: text/html…`、`sec-fetch-mode: navigate`、`sec-fetch-user: ?1`、
    `upgrade-insecure-requests: 1`，官方的 API 调用上一个都不会有。UA、client hints、
    `accept-language`、`accept-encoding`、`sec-fetch-*`、`priority` 改由 `lib/headers.mjs`
    逐个写全，登录地址查询 / 登录交换 / 续期这三条自己建头的通路也一并覆盖。
  - 签到三发补上 9.4 的 `Cache-Control: no-store`。
- `lobsterai_options` 的门控改为服务端模型自报的 `lobsterai-options-v1`（原来是
  `thinking-level-control-v1`，两者在官方语义里不是一回事）；写入时整体替换该字段，不再合并。
- `reasoning` 对象与 `reasoningEffort` 别名一律清除：9.4 的 `compat` 映射只产出 `reasoning_effort`。
- 静态模型表：`deepseek-flash` 上下文改为 1M（与服务端可选档位最大值一致），新增 `MiniMax-M4`。
- 静态回退按套餐过滤订阅专有模型：免费账号不显示 `qwen4-max`、`glm-5.4`、
  `kimi-k3.1-pro-highspeed`；套餐状态取 `/api/user/quota`，读取失败按免费处理。
- 并发上限改为默认 4，可用 `magpie plugin options lobsterai '{"maxConcurrency":N}'` 调整；
  官方客户端没有全局并发上限，只有每会话一个活跃 turn。
- 安装标识改为存放在 Magpie 的 `<magpie-config-dir>/plugin-data/lobai-bridge/installation.json`
  （目录 0700、文件 0600）；没有 Magpie 配置目录时退回 `$XDG_CONFIG_HOME/lobai-bridge/` 或
  `~/.config/lobai-bridge/`。旧路径的文件会自动迁移，安装标识不变。

### 修复

- `auth.usage` 在声明 `latest` 之前就引用了它，导致用量读取每次抛 `ReferenceError`；现在先读最新
  auth 再发请求，请求后再读一次判断是否续期。
- SSE 错误帧里的过期码 `40101` 与 `40100` 一样还原成 HTTP 401，并带 `X-Magpie-Sign-In: expired`。
- 套餐重置 / 订阅到期时间按 LobsterAI 的无时区北京时间解析（与积分项一致），不再受宿主机时区影响；
  纯日期（如 `2026-12-16`）也能识别。
- 签到 `until` 在 DST 切换日按目标 0 点的真实偏移计算，不再差 1 小时。
- wreq 的平台指纹跟随声称平台（macOS 宿主用 `macos`，其余用 `windows`），与 UA / client hints 一致。
- `resolveThinkingLevel` 在模型没有 `off` 档时回退到默认档，不再发送未声明的 `off`。
- 粘贴回调输入中带 `&` 但解析不出 `code` 时按无法识别处理，不再把整串当授权码。
- SSE 解析支持 CR / CRLF 行尾，不再只认 `\n`。
- SSE 响应的 `content-type` 按大小写不敏感匹配，`Text/Event-Stream` 也能正常重组和映射错误。
- 非流式重组保留所有 `choice`，不再只保留 index 0（`n > 1` 时不再丢结果）。
- 用户消息含孤立代理项（lone surrogate）时，`x-lobster-user-message` 编码不再抛 `URIError`
  导致整个请求失败；替换为 U+FFFD。
- 服务端显式 `supportsVideo: false` 时清除之前记住的视频能力，与图片 / 思考 / 工具能力的处理一致。

## [0.5.1] - 2026-12-12

### 变更

- `wreq-js` 从 `optionalDependencies` 移到 `dependencies`，npm 依赖列表可见；它本身不限平台，
  不支持的平台仍能安装，但插件启动时因缺原生绑定直接失败（本来就没有运行时回退）。

## [0.5.0] - 2026-12-12

### 新增

- 处理上游「永远以 SSE 作答、即使请求写了 `stream:false`」：非流式请求把分片重组成
  一个完整的 `chat.completion`；流式请求重放窥探阶段暂存的首帧后继续转发。
- 把藏在 200 里的 SSE 错误帧还原成真正的 HTTP 状态：`40100`→401、`40300`→403、
  `42900`/限流措辞→429，其余→400；401 带 `X-Magpie-Sign-In: expired`。

### 变更

- 输出上限 32768 → 131072（实测 18 个可用模型都接受，`glm-5.3` 自报上限即 131072）。
- 请求归属字段与官方客户端对齐：模型/额度/登录/签到请求改为
  `firstKeyfrom=official&latestKeyfrom=official&version=…&uuid=…[&userId=…]`，
  不再自报 `keyfrom=magpie`。`uuid` 是持久化的安装标识（`~/.config/lobai-bridge/installation.json`，
  可用 `LOBSTERAI_INSTALLATION_UUID` 覆盖）。
- 内容规范化瘦身：只保留去掉 Anthropic/Codex 订阅签名的三条规则（`x-anthropic-billing-header`、
  Claude Code official CLI、Codex CLI），移除「隐藏 DeepSeek Harness」及 `hide_dsh` 选项——官方产品
  本身就是 DSH，隐藏它只会更不像官方。
- 并发上限 4 → 2，贴近单实例桌面端，降低被判异常的风险。
- 所有平台的出站请求都带完整桌面端 UA（Windows/macOS 两套 Electron 串）与配套的
  `sec-ch-ua` / `sec-ch-ua-mobile` / `sec-ch-ua-platform`、`accept-language`——消除 Magpie 的
  Bun 运行时默认漏出的 `User-Agent: Bun/x` 这一最直白特征。
- 官方只发布 macOS(dmg) 与 Windows(nsis) 构建（`electron-builder.json` 无 linux target），
  因此 linux 等非 win/mac 宿主伪装成 **Windows**（UA、client hints、签到 `platform` 三者一致），
  不再发送官方不存在的 Linux 平台；可用 `LOBSTERAI_CLIENT_PLATFORM=win32|darwin` 覆盖。
  （TLS/JA3、HTTP 版本仍由 Bun 决定，请求头改不了。）
- 出站请求改走 **wreq-js**（Rust + BoringSSL，Chrome TLS 握手 + HTTP/2）：chat、模型、额度、签到、
  登录与续期统一用它，配合上面的 UA/client hints。`wreq-js` 列为 `optionalDependencies`，
  **不做运行时回退**（加载失败即插件报错）；代理暂未接管。
- npm 包名改为 `@pasze888/lobai-bridge`（从本 fork 发布，避免与上游 `magpie-lobsterai-auth`
  包名冲突）；安装标识目录随之改为 `~/.config/lobai-bridge/installation.json`。

### 修复

- Kimi 家族（`kimi-k3` / `kimi-k3.1-pro` / `kimi-k2.8-preview` …）整族删除被服务端固定的
  采样参数（`temperature`/`top_p`/`n`/两个 penalty`），不再只处理 `kimi-k3`。
- 只有 `kimi-k3` 本身把 `reasoning_effort` 固定成 `max`；`kimi-k3.1-pro` 不再被强制压成
  `max`。工具历史的 `reasoning_content` 补齐覆盖 `kimi-k3` 前缀家族。
- 没有 `thinkingConfig` 的模型（`qwen3.8-*`、`kimi-k3.1-pro`、`MiniMax-*`、`qwen3.7-*` 等）
  改用逐模型实测档位，走 `reasoning_effort` 透传，不再显示成「无档位」。

### 文档

- 新增 [`docs/client-version-history.md`](docs/client-version-history.md)：官方客户端
  Electron/Chromium 版本历史（40.2.1=Chrome 144 → 43.5.0=Chrome 150，以及 40.2.1 时代与现在的
  请求面差异），说明本插件 UA 固定 Chrome 150、wreq 最高 chrome_149 的取舍。
- README 精简为落地页，细节迁到 `docs/`（登录、模型与思考档位、积分用量、每日签到、请求管线与指纹、
  登录信息与隐私、常见问题、开发），新增索引 [`docs/README.md`](docs/README.md)；
  `README.en.md` 同步精简。README 内的文档链接使用绝对 GitHub URL（npm 包页不解析相对链接）。
- 新增 [`docs/fork-changes.md`](docs/fork-changes.md)（相对上游 BowlongRise 的改动）与
  [`docs/known-limitations.md`](docs/known-limitations.md)（传输指纹、代理、未验证项）。
- 补充第三方代码出处：`lib/sse.mjs`、`lib/assemble.mjs`、`lib/stream-error.mjs` 改编自
  [Jasery/opencode-lobster-auth](https://github.com/Jasery/opencode-lobster-auth)（MIT），
  新增 [`NOTICE`](NOTICE) 附其许可全文。
- `package.json` 的 `repository` / `homepage` / `bugs` 指向本 fork（`pasze888/magpie-lobsterai-auth`）。

## [0.4.0] - 2026-11-22

### 新增

- 新增「LobsterAI 账号（粘贴回调地址）」登录方式（`method: "code"`），适用于 Magpie 跑在
  Docker 或远程服务器、浏览器访问不到容器内 `127.0.0.1` 回调的场景：登录完成后把跳转后的
  回调地址（或其中的 `code`）粘贴回来即可。由 @isdoge 贡献（#2）。
- 回调输入会校验 `state`，并对误贴登录页链接、缺少 `code` 等情况给出明确报错。

### 变更

- 浏览器登录与粘贴回调登录共用登录 URL 构造和登录结果拼装逻辑。

## [0.3.1] - 2026-11-21

### 修复

- 模型上下文窗口取 `/api/models/available` 的 `contextWindowOptions` 最大值：`deepseek-flash`
  现在提供 400K/600K/800K/1M，插件报 1M；没有 options 时仍回退 `contextWindow`。

### 文档

- README 的模型小节说明上下文数值来自上游接口。

## [0.3.0] - 2026-11-18

### 新增

- 请求文本分两层规范化：固定改写已知会被服务端拒绝的句式；另一个插件选项 `hide_dsh`
  默认开启，从系统指令和工具描述里隐去 DeepSeek Harness 名称，可在 Magpie 里关闭。
- 聊天请求补齐桌面端的调用上下文：`traceparent`、`x-lobster-turn-id`、
  `x-lobster-user-message`（用户消息前 200 字符）、`sec-fetch-*`、`accept-language`、
  `priority`。

### 变更

- 客户端标识对齐实测的 LobsterAI 2026.11.16：客户端版本头、能力声明（新增
  `virtual-models-v1`）和 Windows 下的 User-Agent。

### 修复

- 积分卡片每行只显示服务端给的剩余额度，不再出现 `0 / 剩余` 这种假比例；到期日按北京时间计算。

### 文档

- README 增加提示：LobsterAI 明确要求不要通过第三方插件转接账号额度。

## [0.2.2] - 2026-11-17

### 文档

- README 按公开项目重写：徽章、环境要求、隐私说明和常见问题，中英文同步。
- 新增 `CHANGELOG.md`，补齐 0.1.0 以来的版本记录。

## [0.2.1] - 2026-11-17

### 修复

- 积分余额改为合计套餐池与活动赠送：同时读取 `/api/user/profile-summary` 的
  `totalCreditsRemaining` 和 `creditItems`，不再只显示 `/api/user/quota` 里的套餐池。
  账号卡片会按来源分行显示，并带上各自到期日。

## [0.2.0] - 2026-11-17

### 新增

- 实现 Magpie 的 `auth.checkin`：手动 `magpie accounts checkin` 或按天自动领取 LobsterAI
  的每日签到积分，返回本次到账积分、连续天数，以及活动时区次日 0 点的 `until`。

## [0.1.3] - 2026-11-16

### 文档

- 说明与 `magpie-providers-hub` 里 `hub-lobsterai` 渠道的差异。

## [0.1.2] - 2026-11-16

### 变更

- 扩充 npm keywords，改善在 Magpie 插件搜索里的命中率。

## [0.1.1] - 2026-11-16

### 变更

- 发布改为 GitHub Actions + npm Trusted Publishing（OIDC），不再需要 token 或验证码。
- README 简化安装步骤，发布流程移到 `CONTRIBUTING.md`。

## [0.1.0] - 2026-11-16

### 新增

- 首次发布：浏览器登录与回调、Token 手动登录、动态模型列表、`lobsterai_options`
  思考档位与 Kimi K3 请求契约、Token 自动续期、积分用量、多账号、企业账号请求头。

[0.5.1]: https://github.com/pasze888/magpie-lobsterai-auth/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/pasze888/magpie-lobsterai-auth/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/BowlongRise/magpie-lobsterai-auth/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/BowlongRise/magpie-lobsterai-auth/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/BowlongRise/magpie-lobsterai-auth/compare/v0.2.2...v0.3.0
[0.2.2]: https://github.com/BowlongRise/magpie-lobsterai-auth/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/BowlongRise/magpie-lobsterai-auth/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/BowlongRise/magpie-lobsterai-auth/compare/v0.1.3...v0.2.0
[0.1.3]: https://github.com/BowlongRise/magpie-lobsterai-auth/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/BowlongRise/magpie-lobsterai-auth/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/BowlongRise/magpie-lobsterai-auth/compare/v0.1.0...v0.1.1
[0.1.0]: https://www.npmjs.com/package/magpie-lobsterai-auth/v/0.1.0
