# 模型与思考档位

## 模型来源

账号可用模型来自 `GET /api/models/available`，包括当前套餐里的 DeepSeek、Qwen、GLM、
Kimi、MiniMax、Doubao 等真实模型。

- 上下文窗口取该接口返回的 `contextWindowOptions` 最大值，没有时回退 `contextWindow`；
  数值由上游决定，可能调整，插件每次读取都会跟随。
- 输出上限默认 `131072`（接口的 `maxTokens` 常为 `null`；实测 18 个可用模型都接受，
  `glm-5.3` 自报上限即 `[1, 131072]`）。
- 官方客户端的“快速”（`yd-fast`）和“旗舰”（`yd-ultra`）是服务端按会话解析的虚拟预设，
  不是可直接请求的模型。本插件不列出这两个 ID；需要路由时用 Magpie 的模型路由组。
- 模型列表读取失败时保留内置快照（2026-11-13）；登录后再次读取会刷新。
- 订阅专有模型（`qwen4-max`、`glm-5.4`、`kimi-k3.1-pro-highspeed`）只对有效订阅账号显示；
  静态回退会读取 `/api/user/quota` 的套餐状态，免费或读取失败时隐藏。
- 模型上的 `rate` 是 LobsterAI 的**积分倍率**，不是美元价格；`limitedFreeActive` 为 true
  的模型标记为免费。

## 思考档位

分两类模型、两种发送方式：

- **自带 `thinkingConfig` 且服务端自报 `lobsterai-options-v1` 的模型**：走 LobsterAI 私有字段
  `{"lobsterai_options":{"version":1,"thinking":{"level":"off|high|max"}}}`，整体替换、不合并。
  两个条件缺一不可：`thinking-level-control-v1` 只说明模型提供档位，`lobsterai-options-v1`
  才说明它接受这个字段（官方 9.4 的 `collectThinkingProfile` 就是这么判的）。没有后者的模型，
  即使有档位表也走下面的 `reasoning_effort` 透传。
- **没有 `thinkingConfig` 的模型**（`qwen3.8-*`、`kimi-k3.1-pro`、`MiniMax-*`、`qwen3.7-*` 等）：
  上游照样认 `reasoning_effort`。插件按**逐模型实测**的档位声明，并把 Magpie 的
  `reasoning_effort` 原样透传。没实测过的模型不声明档位（显示“thinks, no levels”）。

Kimi 家族：

- 采样参数由服务端固定（`temperature=1`、`top_p=0.95`、两个 penalty=0），因此**整族**删除
  `temperature`/`top_p`/`n`/`presence_penalty`/`frequency_penalty`，否则会被回 `50204`。
- 只有 `kimi-k3` 本身把 `reasoning_effort` 固定成 `max`；`kimi-k3.1-pro` 认完整档位，**不**强制。
- 历史 assistant tool_calls 缺 `reasoning_content` 时补空串（覆盖 `kimi-k3` 前缀家族）。
