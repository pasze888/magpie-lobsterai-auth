# 相对上游的改动

本仓库是 [BowlongRise/magpie-lobsterai-auth](https://github.com/BowlongRise/magpie-lobsterai-auth)
的 fork，基线为上游 `0.4.0`（commit `a9d588f`）。在它之上做了下面这些改动（细节见
[CHANGELOG](../CHANGELOG.md) 的 `[Unreleased]`）：

## 传输 / 指纹

- 出站请求改走 **wreq-js**（Rust + BoringSSL，Chrome TLS 握手 + HTTP/2），替代 Bun 原生 fetch。
  `wreq-js` 列为 `dependencies`；**不做运行时回退**；代理暂未接管。
- 全平台发送完整桌面端 UA + `sec-ch-ua` / `sec-ch-ua-mobile` / `sec-ch-ua-platform`、`accept-language`。
- 官方无 Linux 版，非 win/mac 宿主**伪装成 Windows**（UA、client hints、签到 `platform` 一致）；
  可用 `LOBSTERAI_CLIENT_PLATFORM` 覆盖。
- 请求归属字段对齐官方：`firstKeyfrom`/`latestKeyfrom`=`official` + `uuid` + `userId` + `version`，
  不再自报 `keyfrom=magpie`。落点按 9.4 的 `appendKeyfromQuery` 调用点分：模型清单 GET 与
  档案摘要 GET 拼在 URL 上，`auth/exchange`/`auth/refresh` 放在 body 里，额度 GET、签到接口、
  聊天 URL 都不带。
- **报文层对齐官方 tag `2026.9.4`**：2 项 capabilities、`Chrome/144` 的 UA 与 client hints、
  不发 trace 头、`session_id`/`user_message` 回请求体。理由见
  [客户端版本历史](client-version-history.md)。
- 并发默认 4，可用 `magpie plugin options lobsterai '{"maxConcurrency":N}'` 调整；
  官方客户端没有全局并发上限，只有每会话一个活跃 turn。

## 协议 / 健壮性

- 上游**恒 SSE**（即使 `stream:false`）：非流式请求重组为 `chat.completion`；流式重放首帧续流。
- 把藏在 200 里的错误帧还原成真状态码（40100/40300/42900→401/403/429，其余→400），401 标 `expired`。
- 输出上限 32768 → 131072。
- **逐模型实测**思考档位：没有 `thinkingConfig` 的模型走 `reasoning_effort` 透传。
- Kimi 家族**整族**删除被服务端固定的采样参数；仅 `kimi-k3` 强制 `reasoning_effort=max`；
  `kimi-k3.1-pro` 不再被强制。工具历史补 `reasoning_content`。

## 内容层

- `identity` 瘦身：只保留去掉 Anthropic/Codex 订阅签名的 3 条规则，删除“隐藏 DeepSeek Harness”
  的逻辑与 `hide_dsh` 选项。

## 文档

- 新增本 `docs/` 目录；README 精简为落地页。
- [客户端版本历史](client-version-history.md)、本文件、[已知限制](known-limitations.md)。
- 补充第三方代码出处（`opencode-lobster-auth`，MIT）与 [`NOTICE`](../NOTICE)。