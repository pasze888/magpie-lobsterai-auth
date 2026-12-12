# 登录信息与隐私

Magpie 把插件账号保存在自己的 `plugin-auth.json`（权限 600）。插件**不会读取** LobsterAI
桌面端的数据库、Cookie 或凭据文件，也不会把 token 写进日志。

安装标识（请求里的 `uuid`）只写在插件自己的 `installation.json`：默认
`<magpie-config-dir>/plugin-data/lobai-bridge/installation.json`（0600），没有 Magpie
配置目录时退回 `$XDG_CONFIG_HOME/lobai-bridge/` 或 `~/.config/lobai-bridge/`。它不复用官方
客户端的 `installation_uuid`（那需要读官方 SQLite），也不包含账号信息。

插件只和 LobsterAI 自己的服务器通信：

- `lobsterai-server.youdao.com`（auth、模型、额度、代理、签到）
- `api-overmind.youdao.com`（登录页地址、版本等公开配置）
- `lobsterai.youdao.com`（登录页）

不含遥测，不把任何数据发往别处。

## Token 的生命周期

- 浏览器登录 / Token 登录：access + refresh + 到期时间存进 `plugin-auth.json`，Magpie 在到期前
  通过 `auth.refresh` 续期，refresh token 轮换时一起更新。
- 插件自己不会主动去“验证”或“刷新”凭据；只在 Magpie 要求或请求前发现 JWT 过期时续期。