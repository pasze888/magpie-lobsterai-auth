# 已知限制

- **传输指纹只能做到 Chrome 家族，不是精确对齐。** wreq-js 最高 `chrome_149` profile，官方当前是
  Chrome 150。UA 保持 150（对齐当前官方），TLS 停在 149。见
  [客户端版本历史](client-version-history.md)。
- **不做运行时回退。** `wreq-js` native binding 加载失败就直接报错。平台覆盖：mac x64/arm64、
  linux x64/arm64（gnu/musl）、win x64/arm64、android arm64；其它平台不可用。
- **安装脚本不会运行。** Magpie 的 `bun add` 禁用 postinstall；wreq-js 用预编译 binary 所以没问题，
  但任何需要现编译的 native 包在这里装不上。
- **本地路径安装不装依赖。** `magpie plugin add ./dir` 就地加载，需要目录里已有 `node_modules`。
- **代理未接管。** wreq 的请求不经过 Magpie 的全局代理；用户配了代理时这条链路会失效。
- **未对真实账号做 wreq 端到端验证。** 传输层换成 wreq 后，功能（SSE 重组、错误状态、ATTRIBUTION）
  在本机用伪造上游验证过，但没有对真实 LobsterAI 账号跑整条链路；精确 JA3 白名单是否通过未验证。
- **流式错误的状态码限制。** 请求开始输出后出现的错误无法再改 HTTP 状态，只能作为错误事件透传。
- **逐模型档位可能漂移。** `MEASURED_LEVELS` 是 2026-11-02 的实测快照；上游可能调整，届时需重新实测。
- **企业账号路径未单独验证。** 插件识别企业上下文并发 `X-LobsterAI-Account-Mode` /
  `X-LobsterAI-Enterprise-Id`，但没有针对企业账号做过端到端测试。